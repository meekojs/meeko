/** Ejemplos copiables de la página de stat. */
export const statExamples = {
	stat: `<UIStat label="Visitas" bind:value="1280" detail="Últimos 7 días" />
<UIStat label="Respuestas útiles" value="92 %" />

<!-- Una ayuda junto a la etiqueta -->
<UIStat label="Ingresos" hint="Ventas cobradas, sin impuestos" value="12 400 €" />`,
	kpi: `<!-- Una cifra clave: variación con su color, periodo, tendencia y enlace al detalle -->
<UIStat label="Ingresos" value="12 400 €" bind:change="12.5"
  period="frente a los 30 días anteriores"
  bind:trend="[8.2, 9.1, 8.7, 10.4, 11.2, 10.9, 12.4]" to="/ingresos" />

<!-- Bajar es bueno: un tiempo de respuesta que baja es de éxito -->
<UIStat label="Tiempo de respuesta" value="180 ms" bind:change="-8" good="down" />

<!-- Un texto ya formateado: su signo da la dirección -->
<UIStat label="Pedidos" bind:value="320" change="−8 pedidos" period="este mes" />

<!-- Un sparkline suelto, con área -->
<UISparkline bind:values="visits" area color="primary" />`,
}

/** Los mismos ejemplos, en inglés. */
export const statEnglishExamples = {
	stat: `<UIStat label="Visits" bind:value="1280" detail="Last 7 days" />
<UIStat label="Helpful answers" value="92 %" />

<!-- A hint next to the label -->
<UIStat label="Revenue" hint="Collected sales, without taxes" value="€12,400" />`,
	kpi: `<!-- A key figure: change with its color, period, trend and a link to the detail -->
<UIStat label="Revenue" value="€12,400" bind:change="12.5"
  period="vs. the previous 30 days"
  bind:trend="[8.2, 9.1, 8.7, 10.4, 11.2, 10.9, 12.4]" to="/revenue" />

<!-- Down is good: a response time that goes down is a success -->
<UIStat label="Response time" value="180 ms" bind:change="-8" good="down" />

<!-- A text already formatted: its sign gives the direction -->
<UIStat label="Orders" bind:value="320" change="−8 orders" period="this month" />

<!-- A sparkline on its own, with an area -->
<UISparkline bind:values="visits" area color="primary" />`,
}
