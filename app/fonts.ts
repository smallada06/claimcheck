import localFont from "next/font/local";

/*
 * Archivo variable (weight 100–900, width 62–125%; SIL OFL 1.1, see ./fonts/OFL-Archivo.txt), self-hosted so the app works
 * offline under `font-src 'self'`. Two loader calls share one family name ("Archivo", written out because next/font
 * options must be literals) so the browser picks the Latin or Latin Extended file by unicode-range. Only the Latin upright file is preloaded; next/font also emits a size-adjusted Arial
 * fallback ("Archivo Fallback") so the swap does not move the layout.
 */
export const archivo = localFont({
  src: [
    { path: "./fonts/archivo-latin-wdth-normal.woff2", style: "normal" },
    { path: "./fonts/archivo-latin-wdth-italic.woff2", style: "italic" },
  ],
  weight: "100 900",
  display: "swap",
  variable: "--font-archivo",
  declarations: [
    { prop: "font-family", value: "Archivo" },
    { prop: "font-stretch", value: "62% 125%" },
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
});

export const archivoExt = localFont({
  src: "./fonts/archivo-latin-ext-wdth-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    { prop: "font-family", value: "Archivo" },
    { prop: "font-stretch", value: "62% 125%" },
    {
      prop: "unicode-range",
      value:
        "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
    },
  ],
});
