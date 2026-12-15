/** Ejemplos copiables de la página de carousel. */
export const carouselExamples = {
	carousel: `<script lang="ts">
  const photos = [
    { src: '/photos/1.jpg', alt: 'Costa al amanecer' },
    { src: '/photos/2.jpg', alt: 'Bosque con niebla' },
    { src: '/photos/3.jpg', alt: 'Calle de noche' },
  ]
</script>

<template>
  <UICarousel bind:items="photos" indicators label="Fotos">
    <snippet name="item" params="photo, index">
      <img bind:src="photo.src" bind:alt="photo.alt" class="h-36 w-full rounded-md object-cover" />
    </snippet>
  </UICarousel>
</template>`,
	perView: `<!-- Tres a la vez en pantallas anchas, dos en medias y una en estrechas -->
<UICarousel bind:items="products" bind:perView="3" indicators label="Productos">
  <snippet name="item" params="product">
    <UICard>{product.name}</UICard>
  </snippet>
</UICarousel>`,
	loop: `<!-- Al final, el botón siguiente vuelve a la primera diapositiva -->
<UICarousel loop bind:items="photos" label="En bucle">
  <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" /></snippet>
</UICarousel>`,
	vertical: `<!-- La caja tiene la altura de --ui-carousel-vertical-height -->
<UICarousel orientation="vertical" bind:items="photos" label="Vertical">
  <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" class="h-full w-full object-cover" /></snippet>
</UICarousel>`,
	byHand: `<!-- Sin items, cada hijo directo del snippet default es una diapositiva -->
<UICarousel label="A mano">
  <snippet name="default">
    <section>Primera</section>
    <section>Segunda</section>
    <section>Tercera</section>
  </snippet>
</UICarousel>`,
	index: `<script lang="ts">
  const current = signal(0)
</script>

<template>
  <UICarousel model:index="current" bind:items="photos" indicators label="Fotos">
    <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" /></snippet>
    <snippet name="indicator" params="photo, index, active">
      <img bind:src="photo.thumb" alt="" class="h-10 w-14 object-cover" />
    </snippet>
  </UICarousel>
  <p>{current.value + 1} / {photos.length}</p>
  <UIButton on:click="() => (current.value = photos.length - 1)">Ir a la última</UIButton>
</template>`,
}

/** The same examples, in English. */
export const carouselEnglishExamples = {
	carousel: `<script lang="ts">
  const photos = [
    { src: '/photos/1.jpg', alt: 'Coast at dawn' },
    { src: '/photos/2.jpg', alt: 'Forest in the fog' },
    { src: '/photos/3.jpg', alt: 'Street at night' },
  ]
</script>

<template>
  <UICarousel bind:items="photos" indicators label="Photos">
    <snippet name="item" params="photo, index">
      <img bind:src="photo.src" bind:alt="photo.alt" class="h-36 w-full rounded-md object-cover" />
    </snippet>
  </UICarousel>
</template>`,
	perView: `<!-- Three at once on wide screens, two on medium ones and one on narrow ones -->
<UICarousel bind:items="products" bind:perView="3" indicators label="Products">
  <snippet name="item" params="product">
    <UICard>{product.name}</UICard>
  </snippet>
</UICarousel>`,
	loop: `<!-- At the end, the next button goes back to the first slide -->
<UICarousel loop bind:items="photos" label="Looped">
  <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" /></snippet>
</UICarousel>`,
	vertical: `<!-- The box has the height of --ui-carousel-vertical-height -->
<UICarousel orientation="vertical" bind:items="photos" label="Vertical">
  <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" class="h-full w-full object-cover" /></snippet>
</UICarousel>`,
	byHand: `<!-- Without items, each direct child of the default snippet is a slide -->
<UICarousel label="By hand">
  <snippet name="default">
    <section>First</section>
    <section>Second</section>
    <section>Third</section>
  </snippet>
</UICarousel>`,
	index: `<script lang="ts">
  const current = signal(0)
</script>

<template>
  <UICarousel model:index="current" bind:items="photos" indicators label="Photos">
    <snippet name="item" params="photo"><img bind:src="photo.src" bind:alt="photo.alt" /></snippet>
    <snippet name="indicator" params="photo, index, active">
      <img bind:src="photo.thumb" alt="" class="h-10 w-14 object-cover" />
    </snippet>
  </UICarousel>
  <p>{current.value + 1} / {photos.length}</p>
  <UIButton on:click="() => (current.value = photos.length - 1)">Go to the last one</UIButton>
</template>`,
}
