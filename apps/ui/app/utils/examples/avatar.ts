/** Ejemplos copiables de la página de avatar. */
export const avatarExamples = {
	avatar: `<!-- Iniciales de name; con src, la foto, y si no carga, vuelven las iniciales -->
<UIAvatar name="Ana Pérez" />
<UIAvatar name="Ana Pérez" src="/avatars/ana.webp" size="lg" />

<!-- Tratamiento, color y radio -->
<UIAvatar name="Luis Gómez" variant="solid" color="success" radius="md" />
<UIAvatar name="Marta Ruiz" variant="outline" color="neutral" />

<!-- Sin nombre: el glifo de una persona, o tu snippet fallback -->
<UIAvatar />
<UIAvatar><snippet name="fallback">?</snippet></UIAvatar>

<!-- Dentro de un control que ya tiene nombre, decorativo -->
<UIButton><UIAvatar name="Ana Pérez" decorative size="sm" /> Ana Pérez</UIButton>`,
}

/** Los mismos ejemplos, en inglés. */
export const avatarEnglishExamples = {
	avatar: `<!-- Initials from name; with src, the photo, and if it fails to load the initials come back -->
<UIAvatar name="Ana Pérez" />
<UIAvatar name="Ana Pérez" src="/avatars/ana.webp" size="lg" />

<!-- Treatment, color and radius -->
<UIAvatar name="Luis Gómez" variant="solid" color="success" radius="md" />
<UIAvatar name="Marta Ruiz" variant="outline" color="neutral" />

<!-- Without a name: the glyph of a person, or your fallback snippet -->
<UIAvatar />
<UIAvatar><snippet name="fallback">?</snippet></UIAvatar>

<!-- Inside a control that already has a name, decorative -->
<UIButton><UIAvatar name="Ana Pérez" decorative size="sm" /> Ana Pérez</UIButton>`,
}
