// What a body that waits for its content shares (<UIModal>, <UIDrawer>, <UIPopover>, <UIHoverCard>, <UIDisclosure>,
// <UIAccordion> and <UITabs>): while the loading or the error state takes the place of the content, which is mounted but
// hidden, the status stays in sight. It has no element of its own: a full-height content keeps the body as its container.

/** The body of a component whose loading or error state takes the place of its content. */
export const contentCovered = '[&>:not([data-meeko-ui-content-status])]:hidden'
