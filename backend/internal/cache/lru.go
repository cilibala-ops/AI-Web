// Package cache provides bounded in-process caches with absolute expiry.
package cache

import (
	"container/list"
	"sync"
	"time"
)

type LRU[T any] struct {
	mu       sync.Mutex
	capacity int
	entries  map[string]*list.Element
	recent   list.List
}

type entry[T any] struct {
	key   string
	value T
	until time.Time
}

func New[T any](capacity int) *LRU[T] {
	return &LRU[T]{capacity: capacity, entries: make(map[string]*list.Element)}
}

func (c *LRU[T]) Get(key string, now time.Time) (T, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if e := c.entries[key]; e != nil {
		item := e.Value.(entry[T])
		if now.Before(item.until) {
			c.recent.MoveToFront(e)
			return item.value, true
		}
		c.recent.Remove(e)
		delete(c.entries, key)
	}
	var zero T
	return zero, false
}

func (c *LRU[T]) Put(key string, value T, until time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if e := c.entries[key]; e != nil {
		c.recent.Remove(e)
	}
	c.entries[key] = c.recent.PushFront(entry[T]{key, value, until})
	if len(c.entries) > c.capacity {
		old := c.recent.Remove(c.recent.Back()).(entry[T])
		delete(c.entries, old.key)
	}
}

func (c *LRU[T]) Delete(key string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if e := c.entries[key]; e != nil {
		c.recent.Remove(e)
		delete(c.entries, key)
	}
}

func (c *LRU[T]) Clear() {
	c.mu.Lock()
	defer c.mu.Unlock()
	clear(c.entries)
	c.recent.Init()
}
