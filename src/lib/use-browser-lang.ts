import { useEffect, useState } from "react";
import { detectLang, type Lang } from "./i18n";

export function useBrowserLang(): Lang {
  // Match the SSR language during hydration, then apply the browser preference.
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => setLang(detectLang()), []);
  return lang;
}
