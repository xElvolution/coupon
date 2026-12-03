"use client";
import { WalletProvider } from "@/lib/wallet";
import { MarketsProvider } from "./useMarkets";
import { VaultProvider } from "./useVault";
import { TraderProvider } from "./predict/TraderProvider";
import { I18nProvider } from "@/lib/i18n";
import { CookieBanner } from "@/components/landing/Features";


import type { SnapshotResponse } from "@/lib/types";
import type { ChainMarket } from "@/lib/vault/chain-markets";

export default function Providers({ children, initial, initialMarkets }: { children: React.ReactNode; initial?: SnapshotResponse | null; initialMarkets?: Record<string, ChainMarket> | null }) {
  return (
    <I18nProvider>
      <WalletProvider>
        <MarketsProvider initial={initial}>
          <VaultProvider initialMarkets={initialMarkets}>
            <TraderProvider>{children}<CookieBanner /></TraderProvider>
          </VaultProvider>
        </MarketsProvider>
      </WalletProvider>
    </I18nProvider>
  );
}
