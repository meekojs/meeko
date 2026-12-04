/**
 * A component written straight in a <UIProse> keeps the rhythm of its blocks: no space above it and the gap of a
 * paragraph below, except as the last one. The prose's own rules stop at elements marked with meeko-ui-component.
 */
export const inProse = 'meeko-ui-component [.meeko-ui-prose>&]:mt-0 [.meeko-ui-prose>&]:mb-6 [.meeko-ui-prose>&:last-child]:mb-0'
