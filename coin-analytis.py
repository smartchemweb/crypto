#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
liq_predictor.py
Simple liquidity-hunt predictor CLI

Inputs:
 - current price (float)
 - liq_price_down (float) : giá cột/liquidation cluster "bên dưới" gần nhất (hoặc 0/Enter nếu không có)
 - liq_price_up (float)   : giá cột/liquidation cluster "bên trên" gần nhất (hoặc 0/Enter nếu không có)
 - liq_total_down (float) : tổng thanh khoản (USD) ở dưới (long liquidations)
 - liq_total_up (float)   : tổng thanh khoản (USD) ở trên (short liquidations)
 - oi_trend (0 or 1)      : 1 = OI đang tăng, 0 = OI đang giảm/không tăng
 - funding_trend (0 or 1) : 1 = funding trở nên dương hơn (nhiều long), 0 = funding bớt dương / trở âm (nhiều short)

Output: in các bước tính, score cho mỗi phía, và kết luận phía nào có khả năng bị "săn liq" cao hơn.
"""

import math
import sys

def parse_float_input(s):
    if s is None:
        return None
    s = s.strip()
    if s == "":
        return None
    # accept comma as decimal/thousand separator
    s = s.replace(",", "")
    try:
        return float(s)
    except:
        return None

def prompt(msg, allow_empty=False):
    while True:
        v = input(msg).strip()
        if allow_empty and v == "":
            return None
        if v == "":
            print("⚠️ Vui lòng nhập giá trị (hoặc enter nếu cho phép để trống).")
            continue
        return v

def safe_div(a, b, fallback=0.0):
    try:
        if b == 0:
            return fallback
        return a / b
    except:
        return fallback

def predict_liq_hunt(
    current_price,
    liq_price_down=None,
    liq_price_up=None,
    liq_total_down=0.0,
    liq_total_up=0.0,
    oi_trend=0,
    funding_trend=0
):
    """
    Trả về dict chứa chi tiết tính toán và kết luận.
    oi_trend, funding_trend: expect 0 or 1
    """
    # Normalize None or invalid inputs
    if current_price is None:
        raise ValueError("current_price required")
    for vname in ("liq_price_down", "liq_price_up"):
        if locals().get(vname) in (None, 0):
            # leave None as marker for unavailable
            pass

    # Distances (absolute ticks)
    INF = 1e9
    if liq_price_down is None or liq_price_down == 0:
        distance_down = INF
        liq_total_down = 0.0
    else:
        distance_down = abs(current_price - liq_price_down)
        if distance_down == 0:
            distance_down = 0.0001

    if liq_price_up is None or liq_price_up == 0:
        distance_up = INF
        liq_total_up = 0.0
    else:
        distance_up = abs(liq_price_up - current_price)
        if distance_up == 0:
            distance_up = 0.0001

    # Multipliers reasoning:
    # - OI increasing amplifies likelihood of hunting whichever side has larger liquidity
    # - funding_trend==1 (funding more POSITIVE => more longs) increases probability of hunting DOWN (to liquidate longs)
    # - funding_trend==0 (funding becoming less positive/negative => more shorts) increases probability of hunting UP
    oi_multiplier = 1.25 if oi_trend == 1 else 0.9

    funding_mult_down = 1.4 if funding_trend == 1 else 0.8
    funding_mult_up   = 1.4 if funding_trend == 0 else 0.8

    # base score = liq_total / distance  (more liq closer -> higher)
    base_down = safe_div(liq_total_down, distance_down, fallback=0.0)
    base_up   = safe_div(liq_total_up, distance_up, fallback=0.0)

    # Apply multipliers. Use OI multiplier that slightly favors whichever side has more base liquidity
    # (if both sides zero, both scores remain zero)
    if base_down == 0 and base_up == 0:
        # nothing to hunt
        score_down = 0.0
        score_up = 0.0
    else:
        # decide how oi_multiplier distributes: amplify side with larger base
        if base_down > base_up:
            down_oi_mul = oi_multiplier
            up_oi_mul = 2.0 - oi_multiplier  # complementary (so avg ~=1)
        elif base_up > base_down:
            up_oi_mul = oi_multiplier
            down_oi_mul = 2.0 - oi_multiplier
        else:
            # equal base, apply equally
            down_oi_mul = oi_multiplier
            up_oi_mul = oi_multiplier

        score_down = base_down * down_oi_mul * funding_mult_down
        score_up   = base_up   * up_oi_mul   * funding_mult_up

    # Normalize to probabilities (avoid divide by zero)
    total_score = score_down + score_up
    if total_score <= 0:
        prob_down = prob_up = 0.5  # truly unknown -> 50/50
    else:
        prob_down = score_down / total_score
        prob_up   = score_up / total_score

    # Determine winner
    if prob_down > prob_up:
        prediction = "DƯỚI (hunt down)"
    elif prob_up > prob_down:
        prediction = "TRÊN (hunt up)"
    else:
        prediction = "KHÔNG RÕ (even)"

    # Build explanation text
    explanation = {
        "current_price": current_price,
        "liq_price_down": liq_price_down,
        "liq_price_up": liq_price_up,
        "distance_down": None if distance_down >= 1e8 else distance_down,
        "distance_up": None if distance_up >= 1e8 else distance_up,
        "liq_total_down": liq_total_down,
        "liq_total_up": liq_total_up,
        "oi_trend": oi_trend,
        "funding_trend": funding_trend,
        "oi_multiplier": oi_multiplier,
        "funding_mult_down": funding_mult_down,
        "funding_mult_up": funding_mult_up,
        "base_down": base_down,
        "base_up": base_up,
        "score_down": score_down,
        "score_up": score_up,
        "prob_down": prob_down,
        "prob_up": prob_up,
        "prediction": prediction
    }

    return explanation

def pretty_print(result):
    print("\n===== Liquidity-hunt predictor — kết quả =====")
    print(f"Giá hiện tại: {result['current_price']}")
    print(f"Giá cột liq (DƯỚI): {result['liq_price_down']}  | Tổng liq dưới: {result['liq_total_down']}")
    print(f"Giá cột liq (TRÊN)  : {result['liq_price_up']}  | Tổng liq trên: {result['liq_total_up']}")
    print()
    ddown = result['distance_down']
    dup = result['distance_up']
    print("Khoảng cách tới mục tiêu liq:")
    print(f" - Khoảng cách tới DƯỚI: {ddown if ddown is not None else 'không có mục tiêu (vô hạn)'}")
    print(f" - Khoảng cách tới TRÊN : {dup if dup is not None else 'không có mục tiêu (vô hạn)'}")
    print()
    print("Multipliers:")
    print(f" - OI multiplier: {result['oi_multiplier']}")
    print(f" - Funding multiplier (favor down): {result['funding_mult_down']}")
    print(f" - Funding multiplier (favor up)  : {result['funding_mult_up']}")
    print()
    print("Base scores (liq_total / distance):")
    print(f" - base_down: {result['base_down']:.6g}")
    print(f" - base_up  : {result['base_up']:.6g}")
    print()
    print("Final weighted scores:")
    print(f" - score_down: {result['score_down']:.6g}")
    print(f" - score_up  : {result['score_up']:.6g}")
    print()
    pd = result['prob_down'] * 100
    pu = result['prob_up'] * 100
    print(f"Xác suất tương đối (normalized):  DƯỚI = {pd:.1f}%   TRÊN = {pu:.1f}%")
    print()
    print("KẾT LUẬN:", result['prediction'])
    print("GHI CHÚ: Đây là công cụ phân tích đơn giản dựa trên khoảng cách + tổng liq + xu hướng OI/funding.")
    print("       Không phải dự báo chắc chắn — dùng cùng với hành động quản trị rủi ro (stop, size, timeframes).")
    print("============================================\n")

def main():
    print("🔧 Liquidity-hunt predictor (CLI)")
    print("Nhập giá trị (dùng dấu phẩy hoặc dấu chấm cho hàng nghìn/thập phân). Enter để bỏ trống mục liq price nếu không có.")
    try:
        s = prompt("1) Giá hiện tại (current price): ")
        current_price = parse_float_input(s)
        if current_price is None:
            print("Giá hiện tại không hợp lệ. Thoát.")
            return

        s = prompt("2) Giá cột liq ở DƯỚI gần nhất (liq_price_down) — Enter nếu không có: ", allow_empty=True)
        liq_price_down = parse_float_input(s) if s is not None else None

        s = prompt("3) Giá cột liq ở TRÊN gần nhất (liq_price_up) — Enter nếu không có: ", allow_empty=True)
        liq_price_up = parse_float_input(s) if s is not None else None

        s = prompt("4) Tổng liq ở DƯỚI (USD) (liq_total_down): ")
        liq_total_down = parse_float_input(s)
        if liq_total_down is None:
            liq_total_down = 0.0

        s = prompt("5) Tổng liq ở TRÊN (USD) (liq_total_up): ")
        liq_total_up = parse_float_input(s)
        if liq_total_up is None:
            liq_total_up = 0.0

        # OI trend: 1 = tăng, 0 = giảm/không tăng
        while True:
            s = prompt("6) OI trend (0 = giảm/flat, 1 = tăng) : ")
            if s in ("0","1"):
                oi_trend = int(s)
                break
            print("Nhập 0 hoặc 1.")

        # Funding trend: 1 = funding more POSITIVE (more longs), 0 = funding less positive / negative (more shorts)
        while True:
            s = prompt("7) Funding trend (0 = giảm / bớt dương / nhiều short, 1 = tăng / nhiều long) : ")
            if s in ("0","1"):
                funding_trend = int(s)
                break
            print("Nhập 0 hoặc 1.")

        res = predict_liq_hunt(
            current_price=current_price,
            liq_price_down=liq_price_down,
            liq_price_up=liq_price_up,
            liq_total_down=liq_total_down,
            liq_total_up=liq_total_up,
            oi_trend=oi_trend,
            funding_trend=funding_trend
        )
        pretty_print(res)

    except KeyboardInterrupt:
        print("\nThoát (Ctrl-C).")
    except Exception as e:
        print("Lỗi:", e)
        raise

if __name__ == "__main__":
    main()
