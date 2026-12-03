const DOCK_SELECTOR = "nav, [role=navigation], [data-gafa-bottom-dock], [data-gafa-concierge-bar], .aw-tabs, [data-buq-dock]";
const DECLARED_DOCK_SELECTOR = "[data-gafa-bottom-dock], .aw-tabs, [data-buq-dock]";
const DOCK_OFFSET = "--gafa-browser-banner-dock-offset";

/** Use the top edge of fixed or sticky bottom navigation as the banner's lower boundary. */
export function positionAboveBottomNavigation(banner: HTMLElement): void {
  const viewportHeight = window.innerHeight;
  let offset = 0;
  document.querySelectorAll(DOCK_SELECTOR).forEach((node) => {
    for (let container: Element | null = node; container && container !== document.body; container = container.parentElement) {
      const style = window.getComputedStyle(container);
      const isBottomPositioned = (style.position === "fixed" || style.position === "sticky") &&
        style.bottom !== "auto";
      if (!isBottomPositioned && !container.matches(DECLARED_DOCK_SELECTOR)) continue;
      const { top, width, height } = container.getBoundingClientRect();
      if (width > 0 && height > 0 && top > viewportHeight / 2 && top < viewportHeight && style.visibility !== "hidden") {
        offset = Math.max(offset, viewportHeight - top);
      }
      break;
    }
  });
  const value = `${offset}px`;
  if (banner.style.getPropertyValue(DOCK_OFFSET) !== value) banner.style.setProperty(DOCK_OFFSET, value);
}
