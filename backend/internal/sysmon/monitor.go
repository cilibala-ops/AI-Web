package sysmon

import (
	"context"
	"math"
	"os"
	"runtime"
	"runtime/metrics"
	"sync"
	"time"
)

const (
	defaultSampleInterval = 3 * time.Second
	defaultHistoryLimit   = 60
	defaultBandwidthMbps  = 200.0
)

type CPUMetrics struct {
	Cores        int     `json:"cores"`
	UsagePercent float64 `json:"usagePercent"`
	Load1        float64 `json:"load1"`
	Load5        float64 `json:"load5"`
	Load15       float64 `json:"load15"`
	Available    bool    `json:"available"`
}

type MemoryMetrics struct {
	TotalBytes     uint64  `json:"totalBytes"`
	UsedBytes      uint64  `json:"usedBytes"`
	AvailableBytes uint64  `json:"availableBytes"`
	UsagePercent   float64 `json:"usagePercent"`
	SwapTotalBytes uint64  `json:"swapTotalBytes"`
	SwapUsedBytes  uint64  `json:"swapUsedBytes"`
	Available      bool    `json:"available"`
}

type DiskMetrics struct {
	Mount          string  `json:"mount"`
	TotalBytes     uint64  `json:"totalBytes"`
	UsedBytes      uint64  `json:"usedBytes"`
	AvailableBytes uint64  `json:"availableBytes"`
	UsagePercent   float64 `json:"usagePercent"`
	Available      bool    `json:"available"`
}

type NetworkMetrics struct {
	RxMbps             float64  `json:"rxMbps"`
	TxMbps             float64  `json:"txMbps"`
	TotalMbps          float64  `json:"totalMbps"`
	PeakMbps           float64  `json:"peakMbps"`
	BandwidthLimitMbps float64  `json:"bandwidthLimitMbps"`
	RxTotalBytes       uint64   `json:"rxTotalBytes"`
	TxTotalBytes       uint64   `json:"txTotalBytes"`
	Interfaces         []string `json:"interfaces"`
	Available          bool     `json:"available"`
}

type ProcessMetrics struct {
	PID           int    `json:"pid"`
	UptimeSeconds int64  `json:"uptimeSeconds"`
	Goroutines    int    `json:"goroutines"`
	MemAllocBytes uint64 `json:"memAllocBytes"`
	MemSysBytes   uint64 `json:"memSysBytes"`
	DBSizeBytes   int64  `json:"dbSizeBytes"`
}

type Snapshot struct {
	Timestamp     string         `json:"timestamp"`
	Hostname      string         `json:"hostname"`
	OS            string         `json:"os"`
	Arch          string         `json:"arch"`
	UptimeSeconds uint64         `json:"uptimeSeconds"`
	CPU           CPUMetrics     `json:"cpu"`
	Memory        MemoryMetrics  `json:"memory"`
	Disk          DiskMetrics    `json:"disk"`
	Network       NetworkMetrics `json:"network"`
	Process       ProcessMetrics `json:"process"`
}

type HistoryPoint struct {
	Timestamp  string  `json:"timestamp"`
	CPUPercent float64 `json:"cpuPercent"`
	MemPercent float64 `json:"memPercent"`
	RxMbps     float64 `json:"rxMbps"`
	TxMbps     float64 `json:"txMbps"`
}

type Report struct {
	Current               Snapshot       `json:"current"`
	History               []HistoryPoint `json:"history"`
	SampleIntervalSeconds int            `json:"sampleIntervalSeconds"`
}

type Config struct {
	DBPath             string
	BandwidthLimitMbps float64
	Interval           time.Duration
	HistoryLimit       int
}

type cpuSample struct {
	idle  uint64
	total uint64
}

type netSample struct {
	rxBytes    uint64
	txBytes    uint64
	interfaces []string
	at         time.Time
}

type Monitor struct {
	dbPath         string
	bandwidthLimit float64
	interval       time.Duration
	historyLimit   int
	startedAt      time.Time
	hostname       string
	osPretty       string

	mu          sync.RWMutex
	hasSample   bool
	current     Snapshot
	history     []HistoryPoint
	prevCPU     cpuSample
	hasPrevCPU  bool
	prevNet     netSample
	hasPrevNet  bool
	peakNetMbps float64
}

func NewMonitor(cfg Config) *Monitor {
	interval := cfg.Interval
	if interval <= 0 {
		interval = defaultSampleInterval
	}
	limit := cfg.HistoryLimit
	if limit <= 0 {
		limit = defaultHistoryLimit
	}
	bw := cfg.BandwidthLimitMbps
	if bw <= 0 {
		bw = defaultBandwidthMbps
	}
	host, _ := os.Hostname()
	if host == "" {
		host = "localhost"
	}
	return &Monitor{
		dbPath:         cfg.DBPath,
		bandwidthLimit: bw,
		interval:       interval,
		historyLimit:   limit,
		startedAt:      time.Now(),
		hostname:       host,
		osPretty:       detectOSPretty(),
		history:        make([]HistoryPoint, 0, limit),
	}
}

func (m *Monitor) Start(ctx context.Context) <-chan struct{} {
	m.sampleOnce()
	done := make(chan struct{})
	go func() {
		defer close(done)

		ticker := time.NewTicker(m.interval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				m.sampleOnce()
			}
		}
	}()
	return done
}

func (m *Monitor) Report() Report {
	m.mu.RLock()
	hasSample := m.hasSample
	m.mu.RUnlock()
	if !hasSample {
		m.sampleOnce()
	}

	process := m.collectProcess(time.Now())
	m.mu.RLock()
	defer m.mu.RUnlock()
	hist := make([]HistoryPoint, len(m.history))
	copy(hist, m.history)

	cur := m.current
	cur.Process = process
	if cur.Network.Interfaces != nil {
		ifaces := make([]string, len(cur.Network.Interfaces))
		copy(ifaces, cur.Network.Interfaces)
		cur.Network.Interfaces = ifaces
	} else {
		cur.Network.Interfaces = []string{}
	}

	return Report{
		Current:               cur,
		History:               hist,
		SampleIntervalSeconds: int(m.interval.Seconds()),
	}
}

func (m *Monitor) sampleOnce() {
	now := time.Now()
	raw := collectHostRaw(now)
	process := m.collectProcess(now)

	m.mu.Lock()
	defer m.mu.Unlock()

	cpu := CPUMetrics{
		Cores:     runtime.NumCPU(),
		Load1:     round2(raw.load1),
		Load5:     round2(raw.load5),
		Load15:    round2(raw.load15),
		Available: raw.hasCPU,
	}
	if raw.hasCPU {
		if m.hasPrevCPU {
			cpu.UsagePercent = round2(calcCPUUsage(m.prevCPU, raw.cpu))
		}
		m.prevCPU = raw.cpu
		m.hasPrevCPU = true
	}

	netMetrics := NetworkMetrics{
		BandwidthLimitMbps: m.bandwidthLimit,
		Interfaces:         raw.net.interfaces,
		RxTotalBytes:       raw.net.rxBytes,
		TxTotalBytes:       raw.net.txBytes,
		Available:          raw.hasNet,
	}
	if raw.hasNet {
		if m.hasPrevNet {
			elapsed := raw.net.at.Sub(m.prevNet.at).Seconds()
			if elapsed > 0.1 {
				var rxDelta, txDelta uint64
				if raw.net.rxBytes >= m.prevNet.rxBytes {
					rxDelta = raw.net.rxBytes - m.prevNet.rxBytes
				}
				if raw.net.txBytes >= m.prevNet.txBytes {
					txDelta = raw.net.txBytes - m.prevNet.txBytes
				}
				rxMbps := float64(rxDelta) * 8.0 / elapsed / 1_000_000.0
				txMbps := float64(txDelta) * 8.0 / elapsed / 1_000_000.0
				totalMbps := rxMbps + txMbps
				netMetrics.RxMbps = round2(rxMbps)
				netMetrics.TxMbps = round2(txMbps)
				netMetrics.TotalMbps = round2(totalMbps)
				if totalMbps > m.peakNetMbps {
					m.peakNetMbps = totalMbps
				}
			}
		}
		m.prevNet = raw.net
		m.hasPrevNet = true
	}
	netMetrics.PeakMbps = round2(m.peakNetMbps)

	snap := Snapshot{
		Timestamp:     now.Format(time.RFC3339),
		Hostname:      m.hostname,
		OS:            m.osPretty,
		Arch:          runtime.GOARCH,
		UptimeSeconds: raw.uptimeSeconds,
		CPU:           cpu,
		Memory:        raw.memory,
		Disk:          raw.disk,
		Network:       netMetrics,
		Process:       process,
	}

	m.current = snap
	m.hasSample = true

	pt := HistoryPoint{
		Timestamp:  snap.Timestamp,
		CPUPercent: snap.CPU.UsagePercent,
		MemPercent: snap.Memory.UsagePercent,
		RxMbps:     snap.Network.RxMbps,
		TxMbps:     snap.Network.TxMbps,
	}
	if len(m.history) >= m.historyLimit {
		copy(m.history, m.history[1:])
		m.history[len(m.history)-1] = pt
	} else {
		m.history = append(m.history, pt)
	}

	// Recompute peak across current history window so peak stays fresh.
	var windowPeak float64
	for _, h := range m.history {
		if total := h.RxMbps + h.TxMbps; total > windowPeak {
			windowPeak = total
		}
	}
	m.peakNetMbps = windowPeak
	m.current.Network.PeakMbps = round2(windowPeak)
}

func RuntimeMemory() (heap, total uint64) {
	samples := []metrics.Sample{{Name: "/memory/classes/heap/objects:bytes"}, {Name: "/memory/classes/total:bytes"}}
	metrics.Read(samples)
	return samples[0].Value.Uint64(), samples[1].Value.Uint64()
}

func (m *Monitor) collectProcess(now time.Time) ProcessMetrics {
	heap, total := RuntimeMemory()
	var dbSize int64
	if m.dbPath != "" {
		for _, suffix := range []string{"", "-wal", "-shm"} {
			if st, err := os.Stat(m.dbPath + suffix); err == nil {
				dbSize += st.Size()
			}
		}
	}
	return ProcessMetrics{
		PID:           os.Getpid(),
		UptimeSeconds: int64(now.Sub(m.startedAt).Seconds()),
		Goroutines:    runtime.NumGoroutine(),
		MemAllocBytes: heap,
		MemSysBytes:   total,
		DBSizeBytes:   dbSize,
	}
}

type hostRawSample struct {
	hasCPU        bool
	cpu           cpuSample
	load1         float64
	load5         float64
	load15        float64
	uptimeSeconds uint64
	memory        MemoryMetrics
	disk          DiskMetrics
	hasNet        bool
	net           netSample
}

func round2(v float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
		return 0
	}
	return math.Round(v*100) / 100
}
