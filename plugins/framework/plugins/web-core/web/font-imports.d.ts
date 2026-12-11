// Every font import is an ImportedFont — its URL and its CSS format hint — not
// the bare URL string `vite/client` declares (`framework/font-import`).
// Referenced from `vite-env.d.ts` BEFORE `vite/client`, as `image-imports.d.ts`
// is: the first declaration of a pattern module wins. The shape is written out
// (an ambient file cannot import).

declare module "*.otf" {
  const font: { readonly src: string; readonly format: string };
  export default font;
}

declare module "*.ttf" {
  const font: { readonly src: string; readonly format: string };
  export default font;
}

declare module "*.woff" {
  const font: { readonly src: string; readonly format: string };
  export default font;
}

declare module "*.woff2" {
  const font: { readonly src: string; readonly format: string };
  export default font;
}
