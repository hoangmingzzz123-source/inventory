import type { FaceScan } from "./facePolicy"
import { supabase } from "./supabase"

export const purposes = {
  quote_pdf: "Xuất báo giá PDF", quote_xlsx: "Xuất báo giá Excel",
  quote_list: "Xuất danh sách báo giá", company: "Lưu thông tin công ty",
  defaults: "Lưu mặc định báo giá",
}
export type Purpose = keyof typeof purposes
export type Staff = { id: string; name: string; title: string }
export type Direction = "left" | "right"
export type Prompt = { purpose: Purpose; reference: string; direction: Direction; expires: string }
export type RequestInfo = { purpose: Purpose; reference: string; payload: object }
export type Channel = "camera" | "qr"
export type Approval = { id: string; browser: string; phone: string; direction: Direction; expires: string; channel: Channel }

export async function rpc<T>(name: string, args: object): Promise<T> {
  const { data, error } = await (supabase as any).rpc(name, args)
  if (error) throw new Error(error.message)
  return data
}

function secret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), v => v.toString(16).padStart(2,"0")).join("")
}

export async function startApproval(info: RequestInfo, staff: string, channel: Channel): Promise<Approval> {
  const browser = secret(), phone = secret()
  const data = await rpc<Pick<Approval,"id"|"direction"|"expires">>("face_begin", {
    p_staff: staff, p_purpose: info.purpose, p_reference: info.reference, p_browser: browser,
    p_phone: phone, p_channel: channel, p_payload: info.payload,
  })
  return { ...data, browser, phone, channel }
}

export function finish(info: RequestInfo, request: Approval, cancel = false) {
  return rpc<string>("face_finish", { p_id: request.id, p_browser: request.browser,
    p_purpose: info.purpose, p_payload: info.payload, p_cancel: cancel })
}

export function matchFace(token: string, scan: FaceScan) {
  return rpc<boolean>("face_match", {
    p_phone: token, p_samples: scan.samples, p_checks: scan.checks,
  })
}

export function phoneUrl(token: string) {
  const url = new URL(location.pathname, location.origin)
  url.searchParams.set("face", "1")
  url.hash = token
  return url.href
}
