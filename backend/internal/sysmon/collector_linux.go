//go:build linux

package sysmon

import (
	"os"
	"runtime"
	"syscall"
	"time"
)

func detectOSPretty() string {
	if raw, err := os.ReadFile("/etc/os-release"); err == nil {
		if pretty := parseOSRelease(string(raw)); pretty != "" {
			return pretty
		}
	}
	return runtime.GOOS
}

func collectHostRaw(now time.Time) hostRawSample {
	var out hostRawSample

	if raw, err := os.ReadFile("/proc/stat"); err == nil {
		out.cpu, out.hasCPU = parseProcStat(string(raw))
	}
	if raw, err := os.ReadFile("/proc/loadavg"); err == nil {
		out.load1, out.load5, out.load15, _ = parseProcLoadAvg(string(raw))
	}
	if raw, err := os.ReadFile("/proc/uptime"); err == nil {
		out.uptimeSeconds, _ = parseProcUptime(string(raw))
	}
	if raw, err := os.ReadFile("/proc/meminfo"); err == nil {
		out.memory, _ = parseProcMeminfo(string(raw))
	}
	if raw, err := os.ReadFile("/proc/net/dev"); err == nil {
		out.net, out.hasNet = parseProcNetDev(string(raw), now)
	}
	out.disk = collectDisk("/")

	return out
}

func collectDisk(mount string) DiskMetrics {
	var st syscall.Statfs_t
	if err := syscall.Statfs(mount, &st); err != nil || st.Blocks == 0 {
		return DiskMetrics{Mount: mount}
	}
	bsize := uint64(st.Bsize)
	total := st.Blocks * bsize
	free := st.Bfree * bsize
	avail := st.Bavail * bsize
	var used uint64
	if total >= free {
		used = total - free
	}
	pct := 0.0
	if total > 0 {
		pct = round2(float64(used) / float64(total) * 100.0)
	}
	return DiskMetrics{
		Mount:          mount,
		TotalBytes:     total,
		UsedBytes:      used,
		AvailableBytes: avail,
		UsagePercent:   pct,
		Available:      true,
	}
}
