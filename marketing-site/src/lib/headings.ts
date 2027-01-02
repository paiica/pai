// For content shown under a page title: its own top heading becomes a second
// level one, so the page has a single main heading.
export function demoteH1(html: string): string {
  return html.replace(/<(\/?)h1(?=[\s>])/gi, "<$1h2");
}
