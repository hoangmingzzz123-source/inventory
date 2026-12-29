import { supabase } from "./supabase"

export async function verifyResetCodeAndResetOrganization({
  code,
  orgId,
}: {
  code: string
  orgId: string
}) {
  const factors = await supabase.auth.mfa.listFactors()
  if (factors.error) return { error: factors.error.message }
  const factor = factors.data.totp.find(item => item.status === "verified")
  if (!factor) return { error: "Cần đăng ký ứng dụng xác thực TOTP trước khi xóa dữ liệu." }
  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code })
  if (verified.error) return { error: verified.error.message }
  const { error } = await (supabase as any).rpc("reset_organization_data", {
    p_org_id: orgId,
  })
  if (error) return { error: error.message ?? String(error) }

  try {
    window.localStorage.removeItem(`company-settings:${orgId}`)
    window.localStorage.removeItem(`warehouseos-notifications:org:${orgId}`)
  } catch {
    // The database reset succeeded; browser storage may be unavailable.
  }

  return { error: null }
}
