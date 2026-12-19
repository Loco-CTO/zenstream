/** Desktop scrolls the inset browsing pane. Web scrolls the document. */
export function getPageScrollPane() {
	if (
		!window.zenstreamDesktop &&
		!document.documentElement.hasAttribute("data-zenstream-window")
	)
		return null;
	return document.querySelector<HTMLElement>(".zenstream-window-content");
}
