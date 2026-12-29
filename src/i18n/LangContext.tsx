import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { type Lang, type TKey, t as translate } from "./index"

interface LangCtx {
  lang: Lang
  setLang: (l: Lang) => void
  t: (key: TKey) => string
}

const LangContext = createContext<LangCtx>({
  lang: "vi",
  setLang: () => {},
  t: (key) => translate("vi", key),
})

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(() => {
    try { return localStorage.getItem("warehouseos-language") === "en" ? "en" : "vi" }
    catch { return "vi" }
  })
  useEffect(() => {
    document.documentElement.lang = lang
    try { localStorage.setItem("warehouseos-language", lang) } catch { /* Storage may be disabled. */ }
  }, [lang])
  const t = (key: TKey) => translate(lang, key)
  return <LangContext.Provider value={{ lang, setLang, t }}>{children}</LangContext.Provider>
}

export function useLang() {
  return useContext(LangContext)
}
