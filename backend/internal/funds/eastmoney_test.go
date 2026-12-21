package funds

import (
	"testing"
	"time"
)

func floatPtr(v float64) *float64 { return &v }

func TestNormalizePurchaseStatus(t *testing.T) {
	tests := []struct {
		name      string
		sgzt      string
		maxSG     string
		wantStat  string
		wantLimit *float64
	}{
		{
			name:      "limited 5 CNY",
			sgzt:      "限大额",
			maxSG:     "5",
			wantStat:  StatusLimited,
			wantLimit: floatPtr(5),
		},
		{
			name:      "suspended with stale MAXSG must be 0",
			sgzt:      "暂停申购",
			maxSG:     "100",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
		{
			name:      "suspended with unlimited sentinel must still be suspended",
			sgzt:      "暂停申购",
			maxSG:     "100000000000",
			wantStat:  StatusSuspended,
			wantLimit: floatPtr(0),
		},
		{
			name:      "open with 100000000000 sentinel means unlimited",
			sgzt:      "开放申购",
			maxSG:     "100000000000",
			wantStat:  StatusOpen,
			wantLimit: nil,
		},
		{
			name:      "open with finite cap becomes limited",
			sgzt:      "开放申购",
			maxSG:     "1000",
			wantStat:  StatusLimited,
			wantLimit: floatPtr(1000),
		},
		{
			name:      "open with empty MAXSG means unlimited",
			sgzt:      "开放申购",
			maxSG:     "--",
			wantStat:  StatusOpen,
			wantLimit: nil,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotStat, gotLimit := NormalizePurchaseStatus(tc.sgzt, tc.maxSG)
			if gotStat != tc.wantStat {
				t.Fatalf("status = %q, want %q", gotStat, tc.wantStat)
			}
			if !equalFloatPtr(gotLimit, tc.wantLimit) {
				t.Fatalf("limit = %v, want %v", gotLimit, tc.wantLimit)
			}
		})
	}
}

func TestClassifyLimitChange(t *testing.T) {
	tests := []struct {
		name        string
		prevStatus  string
		prevLimit   *float64
		newStatus   string
		newLimit    *float64
		wantType    string
		wantChanged bool
	}{
		{"unchanged limited", StatusLimited, floatPtr(5), StatusLimited, floatPtr(5), "", false},
		{"relaxed cap", StatusLimited, floatPtr(5), StatusLimited, floatPtr(100), "relaxed", true},
		{"tightened cap", StatusLimited, floatPtr(100), StatusLimited, floatPtr(10), "tightened", true},
		{"suspended", StatusLimited, floatPtr(50), StatusSuspended, floatPtr(0), "suspended", true},
		{"reopened", StatusSuspended, floatPtr(0), StatusLimited, floatPtr(10), "reopened", true},
		{"relaxed to unlimited", StatusLimited, floatPtr(1000), StatusOpen, nil, "relaxed", true},
		{"tightened from unlimited", StatusOpen, nil, StatusLimited, floatPtr(500), "tightened", true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			gotType, gotChanged := ClassifyLimitChange(tc.prevStatus, tc.prevLimit, tc.newStatus, tc.newLimit)
			if gotChanged != tc.wantChanged || gotType != tc.wantType {
				t.Fatalf("got (%q, %v), want (%q, %v)", gotType, gotChanged, tc.wantType, tc.wantChanged)
			}
		})
	}
}

func TestComputeSummary(t *testing.T) {
	items := []FundItem{
		{WatchlistEntry: WatchlistEntry{Code: "270042", IndexType: "nasdaq100"}, Status: StatusLimited, EffectiveDailyLimit: floatPtr(5)},
		{WatchlistEntry: WatchlistEntry{Code: "539001", IndexType: "nasdaq100"}, Status: StatusLimited, EffectiveDailyLimit: floatPtr(10)},
		{WatchlistEntry: WatchlistEntry{Code: "096001", IndexType: "sp500"}, Status: StatusOpen, EffectiveDailyLimit: nil},
		{WatchlistEntry: WatchlistEntry{Code: "050025", IndexType: "sp500"}, Status: StatusSuspended, EffectiveDailyLimit: floatPtr(0)},
	}

	sum := ComputeSummary(items, time.Now().Format(time.RFC3339), 600)
	if sum.TotalFunds != 4 || sum.PurchasableCount != 3 || sum.OpenCount != 1 || sum.LimitedCount != 2 || sum.SuspendedCount != 1 {
		t.Fatalf("unexpected counts: %+v", sum)
	}
	if sum.TotalDailyQuota != 15 || !sum.HasUnlimited {
		t.Fatalf("unexpected quota: total=%v unlimited=%v", sum.TotalDailyQuota, sum.HasUnlimited)
	}
	if sum.NasdaqPurchasable != 2 || sum.SP500Purchasable != 1 {
		t.Fatalf("unexpected index breakdown: %+v", sum)
	}
}
