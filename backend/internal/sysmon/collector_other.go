//go:build !linux

package sysmon

import (
	"runtime"
	"syscall"
	"time"
)

func detectOSPretty() string {
	return runtime.GOOS
}

func collectHostRaw(_ time.Time) hostRawSample {
	return hostRawSample{
		disk: collectDisk("/"),
	}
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
