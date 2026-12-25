package kline

import (
	"math"
	"math/rand/v2"
	"strings"
	"time"

	"observatory/internal/radar"
)

type stock struct{ symbol, name, market string }

func (s stock) code() string {
	if strings.HasPrefix(s.symbol, "demo-") {
		return "DEMO"
	}
	code, _, _ := strings.Cut(s.symbol[2:], ".")
	return code
}

var corpus = []stock{
	{"sh600519", "贵州茅台", "cn"}, {"sz300750", "宁德时代", "cn"}, {"sz002594", "比亚迪", "cn"},
	{"sh600036", "招商银行", "cn"}, {"sh601012", "隆基绿能", "cn"}, {"sz002475", "立讯精密", "cn"},
	{"sh601138", "工业富联", "cn"}, {"sz300308", "中际旭创", "cn"}, {"sh601899", "紫金矿业", "cn"},
	{"sh600900", "长江电力", "cn"}, {"sz000858", "五粮液", "cn"}, {"sh688981", "中芯国际", "cn"},
	{"sh600276", "恒瑞医药", "cn"}, {"sz000333", "美的集团", "cn"},
	{"hk00700", "腾讯控股", "hk"}, {"hk09988", "阿里巴巴", "hk"}, {"hk03690", "美团", "hk"},
	{"hk01810", "小米集团", "hk"}, {"hk09888", "百度集团", "hk"}, {"hk01211", "比亚迪股份", "hk"},
	{"hk09618", "京东集团", "hk"}, {"hk00981", "中芯国际", "hk"}, {"hk00883", "中国海洋石油", "hk"},
	{"hk02015", "理想汽车", "hk"},
	{"usNVDA.OQ", "英伟达", "us"}, {"usAAPL.OQ", "苹果", "us"}, {"usMSFT.OQ", "微软", "us"},
	{"usMETA.OQ", "Meta", "us"}, {"usTSLA.OQ", "特斯拉", "us"}, {"usAMZN.OQ", "亚马逊", "us"},
	{"usGOOG.OQ", "谷歌", "us"}, {"usAMD.OQ", "AMD", "us"}, {"usNFLX.OQ", "奈飞", "us"},
	{"usPDD.OQ", "拼多多", "us"}, {"usBABA.N", "阿里巴巴", "us"}, {"usTSM.N", "台积电", "us"},
}

// Fixed seeds embed three reproducible, synthetic histories. Never mix them
// into the quote cache or identify them as a real company's performance.
var demos = map[string][]radar.DailyBar{
	"cn": synthetic(31, .016), "hk": synthetic(47, .021), "us": synthetic(89, .025),
}

func synthetic(seed uint64, volatility float64) []radar.DailyBar {
	rng := rand.New(rand.NewPCG(seed, 123))
	bars := make([]radar.DailyBar, 0, 600)
	price, drift := 75., 0.
	for day := time.Date(2022, 1, 3, 0, 0, 0, 0, time.UTC); len(bars) < cap(bars); day = day.AddDate(0, 0, 1) {
		if day.Weekday() == time.Saturday || day.Weekday() == time.Sunday {
			continue
		}
		if len(bars)%45 == 0 {
			drift = rng.NormFloat64() * .002
		}
		move := rng.NormFloat64()*volatility + drift
		open := price * math.Exp(rng.NormFloat64()*volatility*.35)
		price = open * math.Exp(move)
		bars = append(bars, radar.DailyBar{Date: day.Format(time.DateOnly), Open: open, Close: price,
			High: max(price, open) * (1 + volatility*rng.Float64()), Low: min(price, open) * (1 - volatility*rng.Float64()),
			Volume: math.Round(1e6 * (.45 + rng.Float64() + math.Abs(move)*28))})
	}
	return bars
}
