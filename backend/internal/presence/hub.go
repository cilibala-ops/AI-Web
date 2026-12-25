// Package presence keeps only ephemeral connections and short-lived ping limits.
package presence

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"math"
	"sort"
	"sync"
	"time"
)

const Anonymous = "深空观测者"

type Location struct {
	Label string `json:"label"`
	Count int    `json:"count"`
}

type Snapshot struct {
	OnlineCount int        `json:"onlineCount"`
	Locations   []Location `json:"locations"`
}

type PingEvent struct {
	ID    string  `json:"id"`
	Label string  `json:"label"`
	X     float64 `json:"x"`
	Y     float64 `json:"y"`
}

type Client struct {
	ID        string
	ip, label string
	// Separate queues keep ping bursts from displacing the latest snapshot.
	snapshots chan []byte
	pings     chan []byte
}

func (c *Client) Snapshots() <-chan []byte { return c.snapshots }

func (c *Client) Pings() <-chan []byte { return c.pings }

type Hub struct {
	ctx     context.Context
	mu      sync.Mutex
	clients map[*Client]struct{}
	limits  map[string]time.Time
	pending *time.Timer
}

func New(ctx context.Context) *Hub {
	return &Hub{ctx: ctx, clients: make(map[*Client]struct{}), limits: make(map[string]time.Time)}
}

func (h *Hub) Done() <-chan struct{} { return h.ctx.Done() }

// OnShutdown is for interrupting a stream already blocked in a socket write.
func (h *Hub) OnShutdown(f func()) func() bool {
	return context.AfterFunc(h.ctx, f)
}

func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients)
}

func id() string {
	var b [6]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func (h *Hub) Subscribe(ip, label string) *Client {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.ctx.Err() != nil || len(h.clients) >= 256 {
		return nil
	}
	n := 0
	for c := range h.clients {
		if c.ip == ip {
			n++
		}
	}
	if n >= 4 {
		return nil
	}
	if label == "" {
		label = Anonymous
	}
	c := &Client{ID: id(), ip: ip, label: label, snapshots: make(chan []byte, 1), pings: make(chan []byte, 4)}
	h.clients[c] = struct{}{}
	h.schedule()
	return c
}

// Locate fills an anonymous connection once the asynchronous GeoIP worker
// has populated the visitor cache for a first-time visitor.
func (h *Hub) Locate(c *Client, label string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.clients[c]; ok && c.label == Anonymous && label != "" {
		c.label = label
		h.schedule()
	}
}

func (h *Hub) Unsubscribe(c *Client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.clients, c)
	h.schedule()
}

// Coalesce changes within a fixed window so constant churn cannot starve updates.
func (h *Hub) schedule() {
	if h.pending != nil || h.ctx.Err() != nil {
		return
	}
	h.pending = time.AfterFunc(250*time.Millisecond, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		h.pending = nil
		if h.ctx.Err() != nil || len(h.clients) == 0 {
			return
		}
		counts := make(map[string]int)
		for c := range h.clients {
			counts[c.label]++
		}
		locations := make([]Location, 0, len(counts))
		for label, count := range counts {
			locations = append(locations, Location{label, count})
		}
		sort.Slice(locations, func(i, j int) bool {
			if locations[i].Count == locations[j].Count {
				return locations[i].Label < locations[j].Label
			}
			return locations[i].Count > locations[j].Count
		})
		payload, _ := json.Marshal(Snapshot{len(h.clients), locations})
		for c := range h.clients {
			select {
			case <-c.snapshots:
			default:
			}
			c.snapshots <- payload
		}
	})
}

func clamp(v float64) float64 {
	if math.IsNaN(v) {
		return .5
	}
	return min(.95, max(.05, v))
}

func (h *Hub) BroadcastPing(ip, label string, x, y float64) (PingEvent, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	if h.ctx.Err() != nil || now.Before(h.limits[ip]) {
		return PingEvent{}, false
	}
	// Also bound memory for POSTs from observers without an active stream.
	if len(h.limits) >= 512 {
		for key, until := range h.limits {
			if !now.Before(until) {
				delete(h.limits, key)
			}
		}
		if len(h.limits) >= 512 {
			return PingEvent{}, false
		}
	}
	h.limits[ip] = now.Add(2 * time.Second)
	if label == "" {
		label = Anonymous
	}
	event := PingEvent{id(), label, clamp(x), clamp(y)}
	payload, _ := json.Marshal(event)
	for c := range h.clients {
		select {
		case c.pings <- payload:
		default:
		}
	}
	return event, true
}
