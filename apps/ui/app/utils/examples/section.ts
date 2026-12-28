/** El enlace a una parte de la página, escrito en la página de UISection. */
export const sectionExamples = {
	anchor: `<UISection
	id="facturas"
	description="Las del último año."
	title="Facturas"
>
	<snippet name="actions">
		<UIButton>Descargar todas</UIButton>
	</snippet>
	<UITable … />
</UISection>

<!-- Desde la misma página, y desde otra. -->
<a href="#facturas">Ver las facturas</a>
<a href="/account#facturas">Ver las facturas</a>`,
}

export const sectionEnglishExamples: typeof sectionExamples = {
	anchor: `<UISection
	id="invoices"
	description="Those of the last year."
	title="Invoices"
>
	<snippet name="actions">
		<UIButton>Download all</UIButton>
	</snippet>
	<UITable … />
</UISection>

<!-- From the same page, and from another. -->
<a href="#invoices">See the invoices</a>
<a href="/account#invoices">See the invoices</a>`,
}
