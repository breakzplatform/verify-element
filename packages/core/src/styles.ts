// The element ships unstyled: plain markup with ve-* classes for the page's own CSS. The only rules
// here keep it usable without any stylesheet (block layout, visually hidden live-region text).
export function injectStyles(document: Document) {
  if (document.querySelector("style[data-verify-element]")) return;
  const style = document.createElement("style");
  style.dataset.verifyElement = "";
  style.textContent = [
    ":where(verify-element){display:block}",
    ":where(.ve-sr){position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}"
  ].join("\n");
  document.head.append(style);
}
