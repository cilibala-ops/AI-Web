package sysmon

import (
	"math"
	"testing"
	"time"
)

func TestParseProcStatAndCalcCPU(t *testing.T) {
	s1, ok := parseProcStat("cpu  1000 0 200 8800 0 0 0 0 0 0\ncpu0 500 0 100 4400 0 0 0 0 0 0\n")
	if !ok {
		t.Fatal("expected parseProcStat s1 ok")
	}
	s2, ok := parseProcStat("cpu  1100 0 250 9650 0 0 0 0 0 0\n")
	if !ok {
		t.Fatal("expected parseProcStat s2 ok")
	}
	// total delta = 11000 - 10000 = 1000, idle delta = 9650 - 8800 = 850 -> busy = 15%
	usage := calcCPUUsage(s1, s2)
	if math.Abs(usage-15.0) > 0.01 {
		t.Fatalf("got %.2f%%, want 15.00%%", usage)
	}
}

func TestParseProcMeminfo(t *testing.T) {
	raw := `MemTotal:        2048000 kB
MemFree:          512000 kB
MemAvailable:    1024000 kB
Buffers:          100000 kB
Cached:           400000 kB
SwapTotal:       1024000 kB
SwapFree:         768000 kB
`
	m, ok := parseProcMeminfo(raw)
	if !ok || !m.Available {
		t.Fatal("expected parseProcMeminfo ok")
	}
	if m.TotalBytes != 2048000*1024 {
		t.Fatalf("total bytes: got %d", m.TotalBytes)
	}
	if m.UsedBytes != 1024000*1024 {
		t.Fatalf("used bytes: got %d", m.UsedBytes)
	}
	if math.Abs(m.UsagePercent-50.0) > 0.01 {
		t.Fatalf("usage percent: got %.2f", m.UsagePercent)
	}
	if m.SwapTotalBytes != 1024000*1024 || m.SwapUsedBytes != 256000*1024 {
		t.Fatalf("swap: total=%d used=%d", m.SwapTotalBytes, m.SwapUsedBytes)
	}
}

func TestParseProcNetDev(t *testing.T) {
	raw := `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999999   10000    0    0    0     0          0         0  9999999   10000    0    0    0     0       0          0
  eth0: 1000000     500    0    0    0     0          0         0  2000000     600    0    0    0     0       0          0
docker0: 500000     200    0    0    0     0          0         0   500000     200    0    0    0     0       0          0
`
	now := time.Now()
	ns, ok := parseProcNetDev(raw, now)
	if !ok {
		t.Fatal("expected parseProcNetDev ok")
	}
	if len(ns.interfaces) != 1 || ns.interfaces[0] != "eth0" {
		t.Fatalf("unexpected interfaces: %v", ns.interfaces)
	}
	if ns.rxBytes != 1000000 || ns.txBytes != 2000000 {
		t.Fatalf("unexpected bytes: rx=%d tx=%d", ns.rxBytes, ns.txBytes)
	}
}

func TestParseLoadUptimeAndOSRelease(t *testing.T) {
	l1, l5, l15, ok := parseProcLoadAvg("0.12 0.34 0.56 1/123 4567\n")
	if !ok || l1 != 0.12 || l5 != 0.34 || l15 != 0.56 {
		t.Fatalf("loadavg: %v %v %v %v", l1, l5, l15, ok)
	}
	up, ok := parseProcUptime("86412.50 170000.00\n")
	if !ok || up != 86412 {
		t.Fatalf("uptime: %d %v", up, ok)
	}
	pretty := parseOSRelease("NAME=\"Ubuntu\"\nPRETTY_NAME=\"Ubuntu 22.04.4 LTS\"\n")
	if pretty != "Ubuntu 22.04.4 LTS" {
		t.Fatalf("os-release: %q", pretty)
	}
}

func TestMonitorReportOnDemand(t *testing.T) {
	m := NewMonitor(Config{BandwidthLimitMbps: 200})
	rep := m.Report()
	if rep.Current.CPU.Cores <= 0 {
		t.Fatalf("expected positive CPU cores, got %d", rep.Current.CPU.Cores)
	}
	if rep.Current.Network.BandwidthLimitMbps != 200 {
		t.Fatalf("expected 200 Mbps limit, got %.2f", rep.Current.Network.BandwidthLimitMbps)
	}
	if len(rep.History) != 1 {
		t.Fatalf("expected 1 history point, got %d", len(rep.History))
	}
}
