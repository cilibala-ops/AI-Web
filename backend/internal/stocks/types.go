package stocks

type Manager struct {
	CIK   string `json:"cik"`
	Name  string `json:"name"`
	Fund  string `json:"fund"`
	Style string `json:"style"`
}

type Summary struct {
	Manager
	ReportDate    string `json:"reportDate"`
	FilingDate    string `json:"filingDate"`
	PriorDate     string `json:"priorDate"`
	FetchedAt     string `json:"fetchedAt"`
	Status        string `json:"status"`
	TotalValueUSD int64  `json:"totalValueUSD"`
	HoldingCount  int    `json:"holdingCount"`
}

type Detail struct {
	Summary
	PriorTotalValueUSD int64     `json:"priorTotalValueUSD,omitempty"`
	Holdings           []Holding `json:"holdings"`
	Exited             []Holding `json:"exited"`
}

type Security struct {
	Ticker string `json:"ticker"`
	Name   string `json:"name"`
}
type Holding struct {
	Security
	WeightDeltaPct *float64 `json:"weightDeltaPct,omitempty"`
	SplitAdjusted  bool     `json:"splitAdjusted,omitempty"`
	CUSIP          string   `json:"cusip"`
	Issuer         string   `json:"issuer"`
	Class          string   `json:"class"`
	PutCall        string   `json:"putCall"`
	ValueUSD       int64    `json:"valueUSD"`
	Shares         int64    `json:"shares"`
	WeightPct      float64  `json:"weightPct"`
	ShareChangePct *float64 `json:"shareChangePct"`
	AvgEstPrice    *float64 `json:"avgEstPrice"`
	Action         string   `json:"action"`
}

type Holder struct {
	CIK       string  `json:"cik"`
	Name      string  `json:"name"`
	WeightPct float64 `json:"weightPct"`
	Action    string  `json:"action"`
}
type ConsensusItem struct {
	Security
	AvgWeightPct    float64  `json:"avgWeightPct"`
	BuyCount        int      `json:"buyCount"`
	ConvictionScore float64  `json:"convictionScore"`
	CUSIP           string   `json:"cusip"`
	HolderCount     int      `json:"holderCount"`
	TotalValueUSD   int64    `json:"totalValueUSD"`
	Holders         []Holder `json:"holders"`
}

type Overview struct {
	Managers  []Summary       `json:"managers"`
	Synced    int             `json:"synced"`
	Consensus []ConsensusItem `json:"consensus"`
}

type Node struct {
	Vol20d    *float64 `json:"vol20d,omitempty"`
	Symbol    string   `json:"symbol"`
	Name      string   `json:"name"`
	Tier      string   `json:"tier"`
	Price     *float64 `json:"price"`
	Change1d  *float64 `json:"change1d"`
	Change5d  *float64 `json:"change5d"`
	Change20d *float64 `json:"change20d"`
	QuoteDate string   `json:"quoteDate"`
	BarDate   string   `json:"barDate"`
}
type Edge struct {
	From     string `json:"from"`
	To       string `json:"to"`
	Relation string `json:"relation"`
}
type Chain struct {
	HKAvg1d       *float64 `json:"hkAvg1d"`
	HKAvg5d       *float64 `json:"hkAvg5d"`
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Nodes         []Node   `json:"nodes"`
	Edges         []Edge   `json:"edges"`
	OverseasAvg1d *float64 `json:"overseasAvg1d"`
	DomesticAvg1d *float64 `json:"domesticAvg1d"`
	OverseasAvg5d *float64 `json:"overseasAvg5d"`
	DomesticAvg5d *float64 `json:"domesticAvg5d"`
	Spread1d      *float64 `json:"spread1d"`
	Spread5d      *float64 `json:"spread5d"`
	Verdict       string   `json:"verdict"`
}
type Chains struct {
	Chains       []Chain `json:"chains"`
	UpdatedAt    string  `json:"updatedAt"`
	HistoryAt    string  `json:"historyAt"`
	RefreshAfter string  `json:"refreshAfter"`
}
type Earnings struct {
	JumpRatio          *float64 `json:"jumpRatio,omitempty"`
	WinCount           int      `json:"winCount"`
	Symbol             string   `json:"symbol"`
	Name               string   `json:"name"`
	Quarter            string   `json:"quarter"`
	FiscalQuarter      string   `json:"fiscalQuarter,omitempty"`
	WindowStart        string   `json:"windowStart"`
	WindowEnd          string   `json:"windowEnd"`
	DaysUntil          int      `json:"daysUntil"`
	BarDate            string   `json:"barDate"`
	PostEarningsAvgAbs *float64 `json:"postEarningsAvgAbs"`
	SampleCount        int      `json:"sampleCount"`
	Volatility20d      *float64 `json:"volatility20d"`
	MaxAbs1y           *float64 `json:"maxAbs1y"`
}
type Calendar struct {
	Items     []Earnings `json:"items"`
	UpdatedAt string     `json:"updatedAt"`
}
