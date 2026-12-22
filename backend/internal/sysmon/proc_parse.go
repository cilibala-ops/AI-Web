package sysmon

import (
	"sort"
	"strconv"
	"strings"
	"time"
)

func parseProcStat(data string) (cpuSample, bool) {
	for _, line := range strings.Split(data, "\n") {
		if !strings.HasPrefix(line, "cpu ") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 5 {
			return cpuSample{}, false
		}
		var total uint64
		var idle uint64
		for i := 1; i < len(fields); i++ {
			v, err := strconv.ParseUint(fields[i], 10, 64)
			if err != nil {
				return cpuSample{}, false
			}
			total += v
			// fields[4] = idle, fields[5] = iowait
			if i == 4 || i == 5 {
				idle += v
			}
		}
		return cpuSample{idle: idle, total: total}, true
	}
	return cpuSample{}, false
}

func calcCPUUsage(prev, curr cpuSample) float64 {
	if curr.total <= prev.total {
		return 0
	}
	totalDelta := curr.total - prev.total
	var idleDelta uint64
	if curr.idle > prev.idle {
		idleDelta = curr.idle - prev.idle
	}
	if idleDelta >= totalDelta {
		return 0
	}
	return float64(totalDelta-idleDelta) / float64(totalDelta) * 100.0
}

func parseProcMeminfo(data string) (MemoryMetrics, bool) {
	values := make(map[string]uint64, 16)
	for _, line := range strings.Split(data, "\n") {
		colon := strings.IndexByte(line, ':')
		if colon <= 0 {
			continue
		}
		key := strings.TrimSpace(line[:colon])
		fields := strings.Fields(line[colon+1:])
		if len(fields) == 0 {
			continue
		}
		v, err := strconv.ParseUint(fields[0], 10, 64)
		if err != nil {
			continue
		}
		// /proc/meminfo reports values in kB (KiB).
		values[key] = v * 1024
	}

	total := values["MemTotal"]
	if total == 0 {
		return MemoryMetrics{}, false
	}

	avail, ok := values["MemAvailable"]
	if !ok {
		avail = values["MemFree"] + values["Buffers"] + values["Cached"]
	}
	if avail > total {
		avail = total
	}
	used := total - avail

	swapTotal := values["SwapTotal"]
	swapFree := values["SwapFree"]
	var swapUsed uint64
	if swapTotal >= swapFree {
		swapUsed = swapTotal - swapFree
	}

	return MemoryMetrics{
		TotalBytes:     total,
		UsedBytes:      used,
		AvailableBytes: avail,
		UsagePercent:   round2(float64(used) / float64(total) * 100.0),
		SwapTotalBytes: swapTotal,
		SwapUsedBytes:  swapUsed,
		Available:      true,
	}, true
}

func isPhysicalNetIface(name string) bool {
	if name == "" || name == "lo" {
		return false
	}
	ignoredPrefixes := []string{
		"docker", "br-", "veth", "virbr", "cni", "flannel", "cali", "tun", "tap", "wg", "kube", "podman",
	}
	for _, p := range ignoredPrefixes {
		if strings.HasPrefix(name, p) {
			return false
		}
	}
	return true
}

func parseProcNetDev(data string, at time.Time) (netSample, bool) {
	var rxTotal, txTotal uint64
	var ifaces []string
	for _, line := range strings.Split(data, "\n") {
		colon := strings.IndexByte(line, ':')
		if colon <= 0 {
			continue
		}
		name := strings.TrimSpace(line[:colon])
		if !isPhysicalNetIface(name) {
			continue
		}
		fields := strings.Fields(line[colon+1:])
		if len(fields) < 10 {
			continue
		}
		rx, err1 := strconv.ParseUint(fields[0], 10, 64)
		tx, err2 := strconv.ParseUint(fields[8], 10, 64)
		if err1 != nil || err2 != nil {
			continue
		}
		rxTotal += rx
		txTotal += tx
		ifaces = append(ifaces, name)
	}
	if len(ifaces) == 0 {
		return netSample{}, false
	}
	sort.Strings(ifaces)
	return netSample{
		rxBytes:    rxTotal,
		txBytes:    txTotal,
		interfaces: ifaces,
		at:         at,
	}, true
}

func parseProcLoadAvg(data string) (float64, float64, float64, bool) {
	fields := strings.Fields(data)
	if len(fields) < 3 {
		return 0, 0, 0, false
	}
	l1, e1 := strconv.ParseFloat(fields[0], 64)
	l5, e2 := strconv.ParseFloat(fields[1], 64)
	l15, e3 := strconv.ParseFloat(fields[2], 64)
	if e1 != nil || e2 != nil || e3 != nil {
		return 0, 0, 0, false
	}
	return l1, l5, l15, true
}

func parseProcUptime(data string) (uint64, bool) {
	fields := strings.Fields(data)
	if len(fields) == 0 {
		return 0, false
	}
	v, err := strconv.ParseFloat(fields[0], 64)
	if err != nil || v < 0 {
		return 0, false
	}
	return uint64(v), true
}

func parseOSRelease(data string) string {
	for _, line := range strings.Split(data, "\n") {
		if strings.HasPrefix(line, "PRETTY_NAME=") {
			val := strings.TrimPrefix(line, "PRETTY_NAME=")
			return strings.Trim(strings.TrimSpace(val), `"`)
		}
	}
	return ""
}
