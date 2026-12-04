//! Fixed point (1e18) natural log / exp and the rate anchored, time aware coupon curve
//! (Pendle / Notional style). All integer, deterministic on SBF.

pub const ONE: i128 = 1_000_000_000_000_000_000;
pub const LN2: i128 = 693_147_180_559_945_309;
pub const YEAR: i128 = 365 * 24 * 3600;
/// trades may not push the coupon side of the pool above 96% (curve gets vertical)
pub const MAX_PROPORTION: i128 = 960_000_000_000_000_000;

/// e^x, x in 1e18 fixed point. None on overflow (x > 40).
pub fn exp(x: i128) -> Option<i128> {
    if x < -41 * ONE {
        return Some(0);
    }
    if x > 40 * ONE {
        return None;
    }
    let k = x.div_euclid(LN2);
    let r = x - k * LN2; // 0 <= r < ln2
    let (mut sum, mut term) = (ONE, ONE);
    for i in 1..40i128 {
        term = term * r / ONE / i;
        if term == 0 {
            break;
        }
        sum += term;
    }
    Some(if k >= 0 { sum << (k as u32) } else { sum >> ((-k) as u32) })
}

/// ln(x), x > 0 in 1e18 fixed point.
pub fn ln(x: i128) -> Option<i128> {
    if x <= 0 {
        return None;
    }
    let (mut m, mut k) = (x, 0i128);
    while m >= 2 * ONE {
        m /= 2;
        k += 1;
    }
    while m < ONE {
        m *= 2;
        k -= 1;
    }
    // ln m = 2 atanh((m-1)/(m+1)), m in [1, 2)
    let s = (m - ONE) * ONE / (m + ONE);
    let s2 = s * s / ONE;
    let (mut sum, mut term, mut n) = (0i128, s, 1i128);
    while term != 0 && n < 200 {
        sum += term / n;
        term = term * s2 / ONE;
        n += 2;
    }
    Some(2 * sum + k * LN2)
}

/// Curve state for one quote. pt = coupons valued at face, asset = USDC reserve, both raw USDC units.
pub struct Curve {
    pub scalar: i128, // 1e18
    pub anchor: i128, // 1e18
    pub t: i128,      // seconds to payout
}

fn ln_odds(p: i128) -> Option<i128> {
    if p <= 0 || p >= ONE {
        return None;
    }
    ln(p * ONE / (ONE - p))
}
pub fn proportion(pt: i128, total: i128) -> Option<i128> {
    if total <= 0 {
        return None;
    }
    Some(pt * ONE / total)
}

impl Curve {
    /// scalar = scalar_root * year / t (steeper near payout); anchor chosen so the exchange rate at
    /// the current proportion equals e^(ln_rate * t / year): the implied rate carries over time.
    pub fn new(pt: i128, asset: i128, ln_rate: i128, scalar_root: i128, t: i128) -> Option<Curve> {
        if t <= 0 || scalar_root <= 0 {
            return None;
        }
        let scalar = scalar_root * YEAR / t;
        let target = exp(ln_rate * t / YEAR)?;
        let p = proportion(pt, pt + asset)?;
        let anchor = target - ln_odds(p)? * ONE / scalar;
        Some(Curve { scalar, anchor, t })
    }
    /// exchange rate (face per USDC, >= 1) at proportion p
    pub fn rate_at(&self, p: i128) -> Option<i128> {
        Some(ln_odds(p)? * ONE / self.scalar + self.anchor)
    }
    /// USDC (gross, before fee) for `pt_to_account` coupons valued at face leaving (+) or entering (-) the pool.
    /// Proportion follows Pendle: (pt - net) / (pt + asset).
    pub fn trade(&self, pt: i128, asset: i128, pt_to_account: i128) -> Option<(i128, i128)> {
        let p = proportion(pt - pt_to_account, pt + asset)?;
        if p > MAX_PROPORTION || p <= 0 {
            return None;
        }
        let er = self.rate_at(p)?;
        if er < ONE {
            return None;
        }
        Some((pt_to_account.abs() * ONE / er, er))
    }
    /// ln implied rate (annual, 1e18) of a post trade state
    pub fn ln_rate(&self, pt: i128, asset: i128) -> Option<i128> {
        let er = self.rate_at(proportion(pt, pt + asset)?)?;
        if er < ONE {
            return None;
        }
        Some(ln(er)? * YEAR / self.t)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn f(x: i128) -> f64 {
        x as f64 / ONE as f64
    }
    #[test]
    fn exp_ln_accuracy() {
        for v in [0.001f64, 0.05, 0.5, 1.0, 1.5, 2.0, 7.3, 1234.5] {
            let x = (v * 1e18) as i128;
            let l = f(ln(x).unwrap());
            assert!((l - v.ln()).abs() < 1e-12, "ln {v}: {l} vs {}", v.ln());
        }
        for v in [-5.0f64, -0.3, 0.0, 0.07, 1.0, 3.3, 20.0] {
            let e = f(exp((v * 1e18) as i128).unwrap());
            assert!(((e - v.exp()) / v.exp()).abs() < 1e-12, "exp {v}");
        }
    }
    #[test]
    fn price_converges_to_face_as_payout_nears() {
        // 100 coupons at face 2.00 USDC (pt = 200 USDC) vs 180 USDC, 8% implied, root 30
        let (pt, asset, lr, root) = (200_000_000i128, 180_000_000i128, ln(108 * ONE / 100).unwrap(), 30 * ONE);
        let mut last = 0.0;
        for days in [365i128, 180, 90, 30, 7, 1] {
            let c = Curve::new(pt, asset, lr, root, days * 86400).unwrap();
            let er = c.rate_at(proportion(pt, pt + asset).unwrap()).unwrap();
            let price = 2.0 / f(er);
            let fair = 2.0 / 1.08f64.powf(days as f64 / 365.0);
            assert!((price - fair).abs() < 1e-9, "{days}d {price} vs {fair}");
            assert!(price > last);
            last = price;
        }
        assert!((last - 2.0).abs() < 0.001);
    }
    #[test]
    fn selling_lowers_price_buying_raises_it() {
        let (pt, asset, lr, root) = (200_000_000i128, 180_000_000i128, ln(108 * ONE / 100).unwrap(), 30 * ONE);
        let c = Curve::new(pt, asset, lr, root, 90 * 86400).unwrap();
        let (sell_usdc, er_sell) = c.trade(pt, asset, -10_000_000).unwrap();
        let (buy_usdc, er_buy) = c.trade(pt, asset, 10_000_000).unwrap();
        assert!(er_sell > er_buy);
        assert!(sell_usdc < buy_usdc);
        // rate goes up after a sell (cheaper coupons = higher yield)
        let r_after = c.ln_rate(pt + 10_000_000, asset - sell_usdc).unwrap();
        assert!(r_after > lr);
    }
}
