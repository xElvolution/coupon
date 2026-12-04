/** Plain language legal pages, shared by the footer links, the cookie banner and Settings > Support & legal */
export interface LegalDoc { title: string; updated: string; sections: { h: string; p: string[] }[] }
const UPDATED = "28 November 2026";
export const LEGAL: Record<string, LegalDoc> = {
  terms: { title: "Terms of use", updated: UPDATED, sections: [
    { h: "What COUPON is", p: ["COUPON is a non-custodial app for tokenized stocks, crypto, perpetuals, split and coupon positions and prediction markets on Solana. We never hold your keys or your funds.", "You sign every transaction yourself with your own wallet or the embedded wallet created at sign in."] },
    { h: "Your responsibilities", p: ["You are responsible for your wallet, your login and every transaction you sign. Keep your recovery details private. COUPON will never ask for a seed phrase or private key.", "You must be allowed to use these services where you live. Some features may not be available in every country."] },
    { h: "No advice", p: ["Prices, charts, yields and dividend dates are information, not investment advice. Estimated dates are marked Est. and can change."] },
    { h: "Availability", p: ["Markets, oracles and the Solana network can be delayed or unavailable. We may change or pause features at any time to protect users."] },
    { h: "Liability", p: ["You use COUPON at your own risk. To the extent the law allows, COUPON is provided as is and we are not liable for losses from market moves, network issues, third party services or user error."] },
  ] },
  privacy: { title: "Privacy policy", updated: UPDATED, sections: [
    { h: "What we handle", p: ["Your public wallet address, which is visible on Solana anyway, and the login method you pick (Google, email, X or a wallet) through our sign in provider Privy.", "Preferences such as nickname, profile picture and notification choices stay on your device."] },
    { h: "What we do not do", p: ["We do not sell your data. We do not run advertising trackers. We never see your private keys."] },
    { h: "Third parties", p: ["Privy handles sign in and embedded wallets. Pyth and Jupiter supply prices. Solana RPC providers process the requests your wallet makes. Each has its own privacy policy."] },
    { h: "Your choices", p: ["You can clear local data any time in Settings under Support & legal, then Clear cache, and you can unlink login methods in Settings under Security."] },
  ] },
  risk: { title: "Risk disclosure", updated: UPDATED, sections: [
    { h: "You can lose money", p: ["Tokenized stocks, crypto, perpetuals and prediction markets are volatile. Prices can move fast and you can lose some or all of what you put in."] },
    { h: "Perpetuals", p: ["Leverage multiplies gains and losses. A position can be liquidated when its margin falls below the maintenance level. Funding is paid or received every hour."] },
    { h: "Tokenized stocks", p: ["A tokenized stock tracks a share but is not a share. Prices follow the market only while it is open and can gap at the open. Dividends depend on each issuer."] },
    { h: "Split and coupon", p: ["Splitting a stock separates its price part from its dividend part. The coupon part earns only if the stock pays dividends, and its value can fall to zero."] },
    { h: "Technology", p: ["Smart contracts, oracles and networks can fail or be attacked. Only use funds you can afford to lose."] },
  ] },
  cookies: { title: "Cookie preferences", updated: UPDATED, sections: [
    { h: "What is stored", p: ["Essential storage keeps you signed in and remembers things like hidden balances. It cannot be turned off.", "Preference storage remembers your nickname, picture, notification choices and the cookie choice you make. It stays on your device."] },
    { h: "Analytics and ads", p: ["COUPON does not use advertising cookies. Any usage statistics are aggregated and contain no personal data."] },
  ] },
};
