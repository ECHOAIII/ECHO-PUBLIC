export const FREE_ONLY_POLICY = Object.freeze({
  id: "free-only",
  paidServicesAllowed: false,
  automaticPaidFallback: false,
  automaticPlanUpgrade: false,
  automaticBillingChanges: false,
  inferenceEnabledByDefault: false,
  quotaExhaustion: "fail-closed",
  productionDataAccess: false
});

export function getRuntimeGates(env = {}) {
  // These are explicit operator declarations, not proof from the provider.
  // Deployment automation independently requires the FREE plan declaration.
  const freePlanDeclared = env.ECHO_CLOUDFLARE_PLAN === "FREE";
  const paidServicesAllowed = false;
  return Object.freeze({
    freePlanDeclared,
    paidServicesAllowed,
    inferenceEnabled: false,
    voiceEnabled: false,
    modelRoutingEnabled: false,
    reason: freePlanDeclared
      ? "The free plan is declared, but inference remains disabled until quota enforcement and provider integration are implemented."
      : "The Cloudflare Free plan has not been explicitly confirmed; all inference remains disabled."
  });
}
