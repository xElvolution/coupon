import { describe, expect, test } from "bun:test";
import { premiumTone, signedPct } from "../src/components/preipo/format";

describe("premium tone", () => {
  test("discount is green, premium is red, moves under 1% stay neutral", () => {
    expect(premiumTone(-0.089)).toBe("text-up");
    expect(premiumTone(-0.03)).toBe("text-up");
    expect(premiumTone(0.099)).toBe("text-down");
    expect(premiumTone(0.015)).toBe("text-down");
    expect(premiumTone(-0.009)).toBe("text-dim");
    expect(premiumTone(0.005)).toBe("text-dim");
    expect(premiumTone(0)).toBe("text-dim");
    expect(premiumTone(null)).toBe("text-dim");
  });
  test("signed percent keeps the sign and one decimal", () => {
    expect(signedPct(-0.03)).toBe("-3.0%");
    expect(signedPct(0.099)).toBe("+9.9%");
  });
});
