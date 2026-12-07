/** Ejemplos copiables de la página de status-dot, en español. */
export const statusDotExamples = {
	statusDot: `<!-- Decorativo: el estado está en el texto de al lado -->
<p><UIStatusDot color="success" /> En línea</p>
<p><UIStatusDot color="warning" /> Pendiente</p>
<p><UIStatusDot color="danger" /> Con errores</p>`,
	appearance: `<UIStatusDot color="primary" />
<UIStatusDot color="neutral" size="sm" />
<UIStatusDot color="info" size="lg" />`,
	effects: `<!-- Halo difuso -->
<UIStatusDot color="primary" size="lg" glow />

<!-- Anillo que se expande, sólo sin movimiento reducido -->
<UIStatusDot color="success" size="lg" pulse />`,
	label: `<!-- Sin texto visible cerca, el estado va en label -->
<UIStatusDot color="success" pulse label="En línea" />`,
}

/** The copyable examples of the status-dot page, in English. */
export const statusDotEnglishExamples = {
	statusDot: `<!-- Decorative: the status is in the text next to it -->
<p><UIStatusDot color="success" /> Online</p>
<p><UIStatusDot color="warning" /> Pending</p>
<p><UIStatusDot color="danger" /> With errors</p>`,
	appearance: `<UIStatusDot color="primary" />
<UIStatusDot color="neutral" size="sm" />
<UIStatusDot color="info" size="lg" />`,
	effects: `<!-- Soft halo -->
<UIStatusDot color="primary" size="lg" glow />

<!-- Ring that spreads, only without reduced motion -->
<UIStatusDot color="success" size="lg" pulse />`,
	label: `<!-- With no visible text nearby, the status goes in label -->
<UIStatusDot color="success" pulse label="Online" />`,
}
