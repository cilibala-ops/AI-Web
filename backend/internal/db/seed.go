package db

import (
	"database/sql"
	"time"
)

type seedFund struct {
	Code       string
	IndexType  string
	ShareClass string
	Note       string
	Starred    int
}

// Verified mainstream NASDAQ-100 and S&P 500 QDII off-exchange funds (A & C classes).
var defaultFunds = []seedFund{
	// NASDAQ-100
	{Code: "270042", IndexType: "nasdaq100", ShareClass: "A", Note: "老牌旗舰纳指联接，长期关注限额变化", Starred: 1},
	{Code: "006479", IndexType: "nasdaq100", ShareClass: "C", Note: "广发纳指 C 类，无申购费", Starred: 1},
	{Code: "000834", IndexType: "nasdaq100", ShareClass: "A", Note: "大成纳指100 A类", Starred: 0},
	{Code: "008971", IndexType: "nasdaq100", ShareClass: "C", Note: "大成纳指100 C类", Starred: 0},
	{Code: "539001", IndexType: "nasdaq100", ShareClass: "A", Note: "建信纳指100 A类，常有小额可买", Starred: 1},
	{Code: "012752", IndexType: "nasdaq100", ShareClass: "C", Note: "建信纳指100 C类", Starred: 0},
	{Code: "040046", IndexType: "nasdaq100", ShareClass: "A", Note: "华安纳指100 联接 A", Starred: 0},
	{Code: "014978", IndexType: "nasdaq100", ShareClass: "C", Note: "华安纳指100 联接 C", Starred: 0},
	{Code: "019172", IndexType: "nasdaq100", ShareClass: "A", Note: "摩根纳斯达克100 A", Starred: 0},
	{Code: "019173", IndexType: "nasdaq100", ShareClass: "C", Note: "摩根纳斯达克100 C", Starred: 0},
	{Code: "018043", IndexType: "nasdaq100", ShareClass: "A", Note: "天弘纳斯达克100 A", Starred: 0},
	{Code: "016532", IndexType: "nasdaq100", ShareClass: "A", Note: "嘉实纳斯达克100 A", Starred: 0},

	// S&P 500
	{Code: "096001", IndexType: "sp500", ShareClass: "A", Note: "大成标普500等权重 A，相对宽裕", Starred: 1},
	{Code: "008401", IndexType: "sp500", ShareClass: "C", Note: "大成标普500等权重 C", Starred: 1},
	{Code: "050025", IndexType: "sp500", ShareClass: "A", Note: "博时标普500 旗舰 A", Starred: 1},
	{Code: "006075", IndexType: "sp500", ShareClass: "C", Note: "博时标普500 联接 C", Starred: 0},
	{Code: "161125", IndexType: "sp500", ShareClass: "A", Note: "易方达标普500 LOF A", Starred: 0},
	{Code: "012860", IndexType: "sp500", ShareClass: "C", Note: "易方达标普500 C", Starred: 0},
	{Code: "007721", IndexType: "sp500", ShareClass: "A", Note: "天弘标普500 FOF A", Starred: 0},
	{Code: "017641", IndexType: "sp500", ShareClass: "A", Note: "摩根标普500 A", Starred: 0},
	{Code: "018064", IndexType: "sp500", ShareClass: "A", Note: "华夏标普500 联接 A", Starred: 0},
	{Code: "017028", IndexType: "sp500", ShareClass: "A", Note: "国泰标普500 联接 A", Starred: 0},
}

func seedDefaultFunds(conn *sql.DB) error {
	var count int
	if err := conn.QueryRow(`SELECT COUNT(*) FROM watchlist_funds`).Scan(&count); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}

	tx, err := conn.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	stmt, err := tx.Prepare(`
		INSERT OR IGNORE INTO watchlist_funds (code, index_type, share_class, note, starred, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`)
	if err != nil {
		return err
	}
	defer stmt.Close()

	now := time.Now().Format(time.RFC3339)
	for _, f := range defaultFunds {
		if _, err := stmt.Exec(f.Code, f.IndexType, f.ShareClass, f.Note, f.Starred, now, now); err != nil {
			return err
		}
	}

	return tx.Commit()
}
