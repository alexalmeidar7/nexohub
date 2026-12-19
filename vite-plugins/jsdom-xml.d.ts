declare module "jsdom" {
  export class JSDOM {
    constructor(xml: string, options: { contentType: "text/xml" });
    readonly window: { readonly document: Document };
  }
}
