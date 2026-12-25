package presence

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"testing"
	"time"
)

func TestLimits(t *testing.T) {
	h := New(t.Context())
	for i := range 256 {
		if h.Subscribe(fmt.Sprint(i/4), "") == nil {
			t.Fatal(i)
		}
		if i == 3 && h.Subscribe("0", "") != nil {
			t.Fatal("per-IP cap")
		}
	}
	if h.Subscribe("another", "") != nil {
		t.Fatal("global cap")
	}
}
func TestSnapshotPingAndShutdown(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	h := New(ctx)
	a := h.Subscribe("a", "上海")
	b := h.Subscribe("b", "上海")
	if a.ID == b.ID {
		t.Fatal("duplicate id")
	}
	select {
	case payload := <-a.Snapshots():
		var s Snapshot
		if json.Unmarshal(payload, &s) != nil || s.OnlineCount != 2 || len(s.Locations) != 1 || s.Locations[0] != (Location{"上海", 2}) {
			t.Fatal(string(payload))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no snapshot")
	}
	h.Unsubscribe(b)
	p, ok := h.BroadcastPing("a", "", -1, 3)
	if !ok || p.X != .05 || p.Y != .95 || p.Label != Anonymous || len(a.Pings()) != 1 || len(b.Pings()) != 0 {
		t.Fatal(p)
	}
	if _, ok := h.BroadcastPing("a", "", 0, 0); ok {
		t.Fatal("rate limit")
	}
	h.limits["a"] = time.Now().Add(-time.Second)
	if p, ok := h.BroadcastPing("a", "", math.NaN(), .2); !ok || p.X != .5 {
		t.Fatal(p)
	}
	cancel()
	<-h.Done()
	if h.Subscribe("c", "") != nil {
		t.Fatal("closed hub")
	}
}

// BenchmarkHubCapacity measures allocations for a full set of client queues,
// including a burst into backlogged receivers. HTTP connection buffers belong
// to net/http and aren't part of this benchmark.
func BenchmarkHubCapacity(b *testing.B) {
	b.ReportAllocs()
	for range b.N {
		ctx, cancel := context.WithCancel(b.Context())
		h := New(ctx)
		for i := range 256 {
			h.Subscribe(fmt.Sprintf("192.0.2.%d", i), "深空观测者")
		}
		for i := range 4 {
			h.BroadcastPing(fmt.Sprint(i), "", .5, .5)
		}
		cancel()
		h.mu.Lock()
		h.pending.Stop()
		h.mu.Unlock()
	}
}
