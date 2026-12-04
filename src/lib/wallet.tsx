"use client";
/**
 * The one place that knows about Privy. The rest of the app keeps using `useWallet`, `useConnection`
 * and `useWalletModal` from here, so every reader of the connected wallet (vault, perps, predict,
 * trader provider) gets the Privy wallet: an external Solana wallet (Phantom, Solflare, Backpack) or an
 * embedded wallet created for email and social users.
 *
 * App ID: NEXT_PUBLIC_PRIVY_APP_ID only. Without it the app still builds and runs read only, and
 * Connect wallet shows a short notice instead of a login.
 *
 * Signing happens locally in the wallet; transactions are sent through the RPC of the current cluster
 * (lib/network.ts), so Privy never needs to know which cluster the app is on beyond the chain tag below.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey, Transaction, VersionedTransaction, type SendOptions } from "@solana/web3.js";
import { PrivyProvider, useLoginWithOAuth, usePrivy, type PrivyClientConfig } from "@privy-io/react-auth";
import { toSolanaWalletConnectors, useCreateWallet, useExportWallet, useSignTransaction, useWallets } from "@privy-io/react-auth/solana";
import { createSolanaRpc, createSolanaRpcSubscriptions } from "@solana/kit";
import { NETWORK, RPC_URL, MAINNET_RPC_URL } from "@/lib/network";
import { Sheet } from "@/components/v3/ui";

export const PRIVY_APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID ?? "";
export const PRIVY_ENABLED = PRIVY_APP_ID.length > 0;

type AnyTx = Transaction | VersionedTransaction;
type SignChain = "solana:mainnet" | "solana:devnet";
type SignFn = <T extends AnyTx>(tx: T, opts?: { chain?: SignChain }) => Promise<T>;

/** the signed in person: how they log in and which of those methods can be linked or removed (Privy) */
export interface AccountInfo {
  id: string | null;
  google: string | null; twitter: string | null; email: string | null;
  wallets: { address: string; name: string }[];
  embedded: string | null;
  link: (m: "google" | "twitter" | "email" | "wallet") => void;
  unlink: (m: "google" | "twitter" | "email" | "wallet") => Promise<void>;
  exportKey: () => Promise<void>;
}

export interface WalletState {
  account: AccountInfo | null;
  /** a wallet is available to sign: logged in and the wallet exists */
  connected: boolean;
  /** logged in, wallet still being created */
  connecting: boolean;
  publicKey: PublicKey | null;
  wallet: { adapter: { name: string; icon?: string } } | null;
  signTransaction?: SignFn;
  signAllTransactions?: <T extends AnyTx>(txs: T[]) => Promise<T[]>;
  sendTransaction: (tx: AnyTx, connection: Connection, opts?: SendOptions) => Promise<string>;
  disconnect: () => Promise<void>;
  openConnect: (method?: LoginHint["method"]) => void;
  /** the sign-in session has been read (Privy ready) */
  authReady: boolean;
  /** signed in with Privy */
  authed: boolean;
}

/** What the sign in screen remembers about the last person who logged in here: how, and a masked label. Never the raw email or handle. */
export interface LoginHint { method: "google" | "twitter" | "email" | "wallet"; label: string }
const HINT_KEY = "coupon.lastLogin";
const maskEmail = (e: string) => { const [u, d = ""] = e.split("@"); return `${u.slice(0, 3)}***@${d ? "****" : ""}`; };
const maskHandle = (h: string) => `@${h.replace(/^@/, "").slice(0, 3)}***`;
const maskAddr = (a: string) => `${a.slice(0, 4)}***${a.slice(-4)}`;
export function useLoginHint(): LoginHint | null {
  const [h, setH] = useState<LoginHint | null>(null);
  useEffect(() => {
    const read = () => { try { const v = JSON.parse(localStorage.getItem(HINT_KEY) || "null"); setH(v && v.method && v.label ? v : null); } catch { setH(null); } };
    read();
    addEventListener("storage", read);
    return () => removeEventListener("storage", read);
  }, []);
  return h;
}

const OFF: WalletState = {
  account: null,
  connected: false, connecting: false, publicKey: null, wallet: null,
  sendTransaction: async () => { throw new Error("Connect a wallet first"); },
  disconnect: async () => {},
  openConnect: () => {},
  authReady: true, authed: false,
};
const Ctx = createContext<WalletState>(OFF);

/** Privy's chain tag for the current cluster (localnet signs like devnet) */
const CHAIN = NETWORK === "mainnet-beta" ? ("solana:mainnet" as const) : ("solana:devnet" as const);
const MAINNET_CHAIN = "solana:mainnet" as const;
const WS_URL = RPC_URL.replace(/^http/, "ws").replace(":8899", ":8900");
const MAINNET_WS = MAINNET_RPC_URL.replace(/^http/, "ws");

let shared: Connection | null = null;
const connectionOnce = () => (shared ??= new Connection(RPC_URL, "confirmed"));
export const useConnection = () => ({ connection: useMemo(connectionOnce, []) });

export const useWallet = () => useContext(Ctx);
export function useWalletModal() {
  const { openConnect } = useContext(Ctx);
  return useMemo(() => ({ visible: false, setVisible: (v: boolean) => { if (v) openConnect(); } }), [openConnect]);
}

const CONFIG: PrivyClientConfig = {
  appearance: {
    theme: "dark",
    accentColor: "#c8f560",
    logo: "/coupon-logo.png",
    landingHeader: "Connect to COUPON",
    walletChainType: "solana-only",
    walletList: ["phantom", "solflare", "backpack", "detected_solana_wallets"],
    showWalletLoginFirst: false,
  },
  // Google first (an embedded Solana wallet is created for it, so Google alone is enough), then email and X;
  // Phantom, Solflare and Backpack are the secondary path
  loginMethodsAndOrder: {
    primary: ["google", "email", "twitter", "phantom"],
    overflow: ["solflare", "backpack", "detected_solana_wallets"],
  },
  externalWallets: { solana: { connectors: toSolanaWalletConnectors() } },
  embeddedWallets: { solana: { createOnLogin: "users-without-wallets" } },
  solana: {
    rpcs: {
      [CHAIN]: { rpc: createSolanaRpc(RPC_URL), rpcSubscriptions: createSolanaRpcSubscriptions(WS_URL) },
      ...(CHAIN === MAINNET_CHAIN ? {} : {
        [MAINNET_CHAIN]: { rpc: createSolanaRpc(MAINNET_RPC_URL), rpcSubscriptions: createSolanaRpcSubscriptions(MAINNET_WS) },
      }),
    },
  },
};

function PrivyBridge({ children }: { children: React.ReactNode }) {
  const { ready, authenticated, login, logout, user, linkGoogle, linkTwitter, linkEmail, linkWallet, unlinkGoogle, unlinkTwitter, unlinkEmail, unlinkWallet } = usePrivy();
  const { wallets } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { createWallet } = useCreateWallet();
  const { initOAuth } = useLoginWithOAuth();
  const { exportWallet } = useExportWallet();
  const w = authenticated ? wallets[0] ?? null : null;
  const address = w?.address ?? null;

  const wRef = useRef(w);
  wRef.current = w;
  const signRef = useRef(signTransaction);
  signRef.current = signTransaction;

  const sign = useCallback<SignFn>(async (tx, opts) => {
    const cur = wRef.current;
    if (!cur) throw new Error("Connect a wallet first");
    const versioned = "version" in tx;
    const bytes = versioned ? (tx as VersionedTransaction).serialize() : (tx as Transaction).serialize({ requireAllSignatures: false, verifySignatures: false });
    const chain = opts?.chain ?? CHAIN;
    const { signedTransaction } = await signRef.current({ transaction: bytes, wallet: cur, chain });
    // hand back the same object with the wallet's signature on it, like an adapter does
    if (versioned) (tx as VersionedTransaction).signatures = VersionedTransaction.deserialize(signedTransaction).signatures;
    else (tx as Transaction).signatures = Transaction.from(signedTransaction).signatures;
    return tx;
  }, []);
  const signAll = useCallback(async <T extends AnyTx>(txs: T[]) => { const out: T[] = []; for (const t of txs) out.push(await sign(t)); return out; }, [sign]);
  const send = useCallback(async (tx: AnyTx, connection: Connection, opts?: SendOptions) => {
    const signed = await sign(tx);
    return connection.sendRawTransaction(signed.serialize(), opts);
  }, [sign]);

  const openConnect = useCallback((method?: LoginHint["method"]) => {
    if (!ready) return;
    if (!authenticated) {
      // quick login: Google and X go straight to the provider; email and wallet open the full list
      if (method === "google" || method === "twitter") { initOAuth({ provider: method }).catch(() => login()); return; }
      login();
      return;
    }
    // logged in but no wallet yet (embedded wallet creation was dismissed): offer it again
    if (!wRef.current) createWallet().catch(() => {});
  }, [ready, authenticated, login, createWallet, initOAuth]);
  // remember how this person signed in, masked, for the welcome back screen
  useEffect(() => {
    if (!authenticated || !user) return;
    const hint: LoginHint | null = user.google?.email ? { method: "google", label: maskEmail(user.google.email) }
      : user.twitter?.username ? { method: "twitter", label: maskHandle(user.twitter.username) }
      : user.email?.address ? { method: "email", label: maskEmail(user.email.address) }
      : address ? { method: "wallet", label: maskAddr(address) } : null;
    if (hint) try { localStorage.setItem(HINT_KEY, JSON.stringify(hint)); } catch {}
  }, [authenticated, user, address]);
  const disconnect = useCallback(async () => { await logout(); }, [logout]);


  const account = useMemo<AccountInfo | null>(() => {
    if (!authenticated || !user) return null;
    const ext = user.linkedAccounts.filter((a) => a.type === "wallet" && a.chainType === "solana") as { address: string; walletClientType?: string }[];
    const embedded = ext.find((a) => a.walletClientType === "privy")?.address ?? null;
    return {
      id: user.id, google: user.google?.email ?? null, twitter: user.twitter?.username ?? null, email: user.email?.address ?? null,
      wallets: ext.filter((a) => a.walletClientType !== "privy").map((a) => ({ address: a.address, name: a.walletClientType ?? "Wallet" })), embedded,
      link: (m) => { if (m === "google") linkGoogle(); else if (m === "twitter") linkTwitter(); else if (m === "email") linkEmail(); else linkWallet(); },
      unlink: async (m) => {
        if (m === "google" && user.google) await unlinkGoogle(user.google.subject);
        else if (m === "twitter" && user.twitter) await unlinkTwitter(user.twitter.subject);
        else if (m === "email" && user.email) await unlinkEmail(user.email.address);
        else if (m === "wallet") for (const a of ext.filter((x) => x.walletClientType !== "privy")) await unlinkWallet(a.address);
      },
      exportKey: async () => { if (embedded) await exportWallet({ address: embedded }); },
    };
  }, [authenticated, user, linkGoogle, linkTwitter, linkEmail, linkWallet, unlinkGoogle, unlinkTwitter, unlinkEmail, unlinkWallet, exportWallet]);

  const value = useMemo<WalletState>(() => ({
    account,
    connected: !!address,
    connecting: authenticated && !address,
    publicKey: address ? new PublicKey(address) : null,
    wallet: w ? { adapter: { name: w.standardWallet.name, icon: w.standardWallet.name === "Privy" ? undefined : w.standardWallet.icon } } : null,
    signTransaction: address ? sign : undefined,
    signAllTransactions: address ? signAll : undefined,
    sendTransaction: send,
    disconnect,
    openConnect,
    authReady: ready, authed: ready && authenticated,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [account, address, authenticated, ready, sign, signAll, send, disconnect, openConnect]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function Unconfigured({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const value = useMemo<WalletState>(() => ({ ...OFF, openConnect: () => setOpen(true) }), []);
  return (
    <Ctx.Provider value={value}>
      {children}
      <Sheet open={open} onClose={() => setOpen(false)} title="Connect wallet">
        <p className="py-6 text-center text-[13.5px] text-dim">Wallet sign in is not available yet.</p>
      </Sheet>
    </Ctx.Provider>
  );
}

export function WalletProvider({ children }: { children: React.ReactNode }) {
  if (!PRIVY_ENABLED) return <Unconfigured>{children}</Unconfigured>;
  return (
    <PrivyProvider appId={PRIVY_APP_ID} config={CONFIG}>
      <PrivyBridge>{children}</PrivyBridge>
    </PrivyProvider>
  );
}
