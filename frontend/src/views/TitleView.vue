<template>
  <div class="min-h-screen lg:h-screen bg-background text-foreground selection:bg-primary selection:text-primary-foreground relative" :class="isSidebarLayout ? 'flex flex-col md:flex-row lg:overflow-hidden' : 'flex flex-col lg:overflow-hidden'">
    <Sidebar
      v-if="isSidebarLayout"
      :activeType="navType"
      @filter-type="handleNavFilter"
      @update:searchQuery="handleNavSearch"
    />
    <Navbar
      v-else
      :activeType="navType"
      @filter-type="handleNavFilter"
      @update:searchQuery="handleNavSearch"
    />

    <div class="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
    <!-- Breadcrumbs and back bar -->
    <nav class="bg-muted/40 border-b border-border/80 flex-shrink-0 z-20">
      <div class="page-width mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between gap-3 text-xs">
        <div class="flex items-center gap-2.5 min-w-0">
          <button
            @click="goBack"
            class="h-9 sm:h-7 px-3 sm:px-2.5 rounded-lg bg-background hover:bg-muted text-foreground transition active:scale-95 flex items-center gap-1.5 text-xs font-medium border border-border flex-shrink-0 shadow-sm"
            :title="$t('title.nav.backToShelf')"
          >
            <ArrowLeft class="w-3.5 h-3.5" />
            <span class="hidden sm:inline">{{ $t('common.back') }}</span>
          </button>

          <div class="h-3.5 w-[1px] bg-border flex-shrink-0" />

          <div class="flex items-center gap-1.5 text-muted-foreground truncate">
            <router-link to="/" class="hover:text-foreground transition">{{ $t('title.nav.shelf') }}</router-link>
            <ChevronRight class="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
            <span class="hover:text-foreground transition cursor-pointer" @click="goBackToType">{{ vocab.type }}</span>
            <ChevronRight class="w-3.5 h-3.5 flex-shrink-0 opacity-60" />
            <span class="font-semibold text-foreground truncate max-w-[200px] sm:max-w-md">
              {{ series?.name || $t('title.nav.details') }}
            </span>
          </div>
        </div>

        <div class="flex items-center gap-2 text-muted-foreground flex-shrink-0">
          <span v-if="!isSingle" class="text-[11px] font-mono">
            {{ unitsLabel(series?.volumeCount || 0) }}
          </span>
        </div>
      </div>
    </nav>

    <div v-if="loading" class="flex-1 flex flex-col items-center justify-center py-24 gap-3 text-muted-foreground">
      <Loader2 class="w-8 h-8 animate-spin text-primary" />
      <p class="text-xs font-mono">{{ $t('common.loading') }}</p>
    </div>

    <div v-else-if="error" class="flex-1 max-w-lg mx-auto px-4 py-20 text-center flex flex-col items-center justify-center">
      <div class="w-12 h-12 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center mb-4">
        <AlertCircle class="w-6 h-6" />
      </div>
      <h2 class="text-lg font-bold text-foreground">{{ error }}</h2>
      <p class="text-xs text-muted-foreground mt-1 mb-6">{{ $t('title.errors.loadHint') }}</p>
      <button
        @click="goBack"
        class="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition shadow-sm"
      >
        {{ $t('title.nav.returnToShelf') }}
      </button>
    </div>

    <!-- One scrolling page: hero, then sections. -->
    <main v-else-if="series" class="flex-1 lg:min-h-0 lg:overflow-y-auto">
      <!-- ─── Banner: the TMDB backdrop, with the title's logo when it has one ─────── -->
      <section v-if="backdropUrl" class="relative h-[34vh] min-h-[200px] max-h-[520px] overflow-hidden bg-black">
        <img
          :src="backdropUrl"
          :srcset="backdropSrcset"
          sizes="100vw"
          alt=""
          class="absolute inset-0 w-full h-full object-cover object-[center_25%]"
        />
        <div class="absolute inset-0 bg-gradient-to-b from-black/10 via-black/25 to-background pointer-events-none" />
        <div v-if="logoUrl" class="title-indent relative h-full page-width mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-center">
          <img
            :src="logoUrl"
            :alt="series.name"
            class="max-h-[45%] max-w-[min(520px,70%)] object-contain drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)]"
          />
        </div>
      </section>

      <!-- ─── Hero: artwork, what it is, what to do, and the key facts ─────────────── -->
      <!-- With a banner the poster rises into it on wide full-width pages, so the hero mustn't clip. -->
      <section class="relative border-b border-border/60" :class="backdropUrl ? '' : 'overflow-hidden'">
        <template v-if="!backdropUrl">
          <div
            class="absolute inset-0 opacity-20 dark:opacity-25 blur-3xl scale-125 pointer-events-none bg-center bg-cover"
            :style="{ backgroundImage: `url(${primaryCoverUrl})` }"
          />
          <div class="absolute inset-0 bg-gradient-to-b from-background/30 via-background/70 to-background pointer-events-none" />
        </template>

        <div class="relative page-width mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <div class="flex flex-col sm:flex-row gap-6 lg:gap-10 items-center sm:items-start">
            <!-- Poster (a 3D stack for a multi-volume book/comic series) -->
            <div class="title-poster relative w-44 sm:w-52 md:w-64 lg:w-72 aspect-[2/3] flex-shrink-0" :class="{ 'has-banner': backdropUrl }">
              <template v-if="!isVideoType">
                <div
                  v-if="series.volumes?.length > 2"
                  class="absolute inset-0 rounded-xl bg-muted/60 border border-border/40 shadow-sm"
                  style="transform: translate(6px, -6px) rotate(2.5deg); z-index: 1"
                />
                <div
                  v-if="series.volumes?.length > 1"
                  class="absolute inset-0 rounded-xl bg-muted/80 border border-border/60 shadow-md"
                  style="transform: translate(3px, -3px) rotate(1.2deg); z-index: 2"
                />
              </template>
              <div class="absolute inset-0 rounded-xl overflow-hidden bg-card border border-border/80 shadow-2xl" style="z-index: 3">
                <img :src="primaryCoverUrl" :alt="series.name" class="w-full h-full object-cover" :class="isSingle && single.offloaded_at ? 'art-offloaded' : ''" />
                <AvailabilityBadge v-if="isSingle && single.offloaded_at" kind="offloaded" :since="single.offloaded_at" class="absolute top-3 left-3" />
                <div v-if="isSingle && (single.progress_percent > 0 || single.is_finished)" class="absolute bottom-0 inset-x-0 h-1.5 bg-black/50">
                  <div
                    class="h-full"
                    :class="single.is_finished ? 'bg-emerald-500' : 'bg-primary'"
                    :style="{ width: `${single.is_finished ? 100 : single.progress_percent}%` }"
                  />
                </div>
              </div>
            </div>

            <!-- Title, facts, actions -->
            <div class="title-text flex-1 min-w-0 max-w-4xl flex flex-col gap-3.5 text-center sm:text-left">
              <div>
                <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2 mb-2">
                  <span class="text-[11px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-semibold">
                    {{ series.standalone ? $t(`common.mediaType.${typeKey}`) : vocab.series }}
                  </span>
                  <span v-if="shownStatus" class="text-xs font-medium px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">
                    {{ shownStatus }}
                  </span>
                </div>
                <h1 class="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-foreground">
                  {{ series.name }}
                </h1>
                <!-- Year · runtime · seasons/episodes · age rating -->
                <p v-if="metaLine.length" class="mt-2 text-sm text-muted-foreground flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-1">
                  <template v-for="(part, i) in metaLine" :key="part">
                    <span v-if="i > 0" class="text-muted-foreground/50" aria-hidden="true">·</span>
                    <span :class="part === ageRating ? 'px-1.5 rounded border border-muted-foreground/40 text-xs font-semibold' : ''">{{ part }}</span>
                  </template>
                </p>
              </div>

              <!-- Ratings. On a series this rates one entry; each entry's star button switches it. -->
              <div ref="heroRatingEl">
                <RatingBar
                  v-if="heroRatingItem"
                  :item="heroRatingItem"
                  :label="heroRatingLabel"
                  align="responsive"
                  @rated="handleRated"
                />
              </div>

              <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <button
                  v-if="series.nextVolume"
                  @click="openVolumeReader(series.nextVolume)"
                  class="flex-1 sm:flex-none min-w-0 h-11 sm:h-10 px-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 active:scale-95 font-semibold text-sm transition shadow-md shadow-primary/20 flex items-center justify-center gap-2 group"
                >
                  <Play v-if="smartCtaState.isResume || isTimeBasedType" class="w-4 h-4 fill-current group-hover:scale-110 transition-transform" />
                  <Book v-else-if="!smartCtaState.isFinished" class="w-4 h-4 group-hover:scale-110 transition-transform" />
                  <BookOpen v-else class="w-4 h-4 group-hover:scale-110 transition-transform" />
                  <span class="whitespace-nowrap">{{ smartCtaState.label }}</span>
                  <!-- On a phone the detail truncates rather than wrapping the button. -->
                  <span v-if="smartCtaState.subLabel" class="min-w-0 truncate text-xs font-normal opacity-80 tabular-nums">
                    · {{ smartCtaState.subLabel }}
                  </span>
                </button>

                <!-- Secondary actions: labelled buttons on wider screens, a labelled "⋯" menu on phones. -->
                <button
                  v-for="action in heroActions"
                  :key="action.key"
                  @click="action.run"
                  :disabled="action.disabled"
                  :aria-pressed="action.pressed"
                  class="hero-btn"
                  :class="[action.onPhone ? 'flex' : 'hidden sm:flex', action.btnClass]"
                  :title="action.title"
                >
                  <component :is="action.icon" class="w-4 h-4" :class="[action.iconClass, action.spin ? 'animate-spin' : '']" />
                  <span>{{ action.label }}</span>
                </button>

                <div v-if="phoneMenuActions.length" class="relative sm:hidden">
                  <button
                    @click="showActionMenu = !showActionMenu"
                    class="hero-btn !h-11 !w-11 !px-0 justify-center"
                    :aria-label="$t('title.actions.more')"
                    aria-haspopup="menu"
                    :aria-expanded="String(showActionMenu)"
                  >
                    <MoreHorizontal class="w-5 h-5" />
                  </button>
                  <template v-if="showActionMenu">
                    <div class="fixed inset-0 z-40" @click="showActionMenu = false" />
                    <div role="menu" class="absolute right-0 top-full mt-2 z-50 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card shadow-2xl py-1.5 text-left">
                      <button
                        v-for="action in phoneMenuActions"
                        :key="action.key"
                        role="menuitem"
                        :disabled="action.disabled"
                        @click="showActionMenu = false; action.run()"
                        class="w-full h-11 px-3.5 flex items-center gap-3 text-sm font-medium text-foreground hover:bg-muted/70 disabled:opacity-50 transition"
                      >
                        <component :is="action.icon" class="w-4 h-4 flex-shrink-0" :class="[action.iconClass, action.spin ? 'animate-spin' : '']" />
                        <span class="truncate">{{ action.label }}</span>
                      </button>
                    </div>
                  </template>
                </div>
              </div>

              <!-- Progress through a series (a single title shows it on the poster) -->
              <div v-if="!isSingle" class="w-full max-w-md mx-auto sm:mx-0">
                <div class="flex items-center justify-between text-xs mb-1.5">
                  <span class="text-muted-foreground font-medium">{{ $t('title.progress.label') }}</span>
                  <span class="font-medium text-foreground tabular-nums">
                    {{ series.skippedCount
                      ? typed('progressOfSkipped', { read: series.readCount, count: series.skippedCount, total: series.volumeCount })
                      : typed('progressOf', { read: series.readCount, count: series.volumeCount }) }}
                    <span class="text-muted-foreground">· {{ percent(series.overallProgress) }}</span>
                  </span>
                </div>
                <div class="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                  <div
                    class="h-full transition-all duration-500 rounded-full"
                    :class="series.overallProgress >= 100 ? 'bg-emerald-500' : 'bg-primary'"
                    :style="{ width: `${series.overallProgress}%` }"
                  />
                </div>
              </div>
              <p v-else-if="hasStarted(single) && !single.is_finished" class="text-xs text-muted-foreground tabular-nums">
                {{ singleProgressLabel }}
              </p>

              <!-- Offloaded: removed to free space, history kept -->
              <p v-if="isSingle && single.offloaded_at" class="text-xs text-muted-foreground leading-relaxed max-w-xl mx-auto sm:mx-0 flex items-start gap-2 text-left">
                <Archive class="w-4 h-4 flex-shrink-0 mt-px" />
                <span>{{ $t('title.offloaded.single') }}</span>
              </p>
              <p v-else-if="!isSingle && series.offloadedCount" class="text-xs text-muted-foreground flex items-center gap-2 justify-center sm:justify-start">
                <Archive class="w-4 h-4 flex-shrink-0" />
                <span>{{ series.offloadedCount === series.volumeCount ? typed('offloadedAll') : typed('offloadedSome', { count: series.offloadedCount, total: series.volumeCount }) }}</span>
              </p>

              <p v-if="credits?.tagline" class="text-base italic text-foreground/80">{{ credits.tagline }}</p>
              <!-- A collection's "description" is just its first film's plot; each film lists its own below. -->
              <div v-if="series.description && !isMovieCollection">
                <p
                  class="text-sm text-foreground/85 leading-relaxed whitespace-pre-line text-left max-w-[110ch]"
                  :class="overviewExpanded ? '' : 'line-clamp-4'"
                >{{ series.description }}</p>
                <button
                  v-if="series.description.length > 320"
                  @click="overviewExpanded = !overviewExpanded"
                  class="mt-1 text-xs font-semibold text-primary hover:underline"
                >
                  {{ overviewExpanded ? $t('common.showLess') : $t('title.overview.readMore') }}
                </button>
              </div>

              <!-- Key facts: Genres, Director, Writers, Studios… -->
              <dl v-if="infoRows.length" class="grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm text-left">
                <template v-for="row in infoRows" :key="row.label">
                  <dt class="text-muted-foreground">{{ row.label }}</dt>
                  <dd class="text-foreground font-medium min-w-0 break-words">{{ row.value }}</dd>
                </template>
              </dl>
            </div>
          </div>
        </div>
      </section>

      <!-- On a wide full-width page this lines up with the text beside the poster (.title-indent). -->
      <div class="title-indent page-width mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-10">
        <!-- ─── Seasons & episodes (shows, anime) ───────────────────────────────────── -->
        <section v-if="isEpisodic" class="flex flex-col gap-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 class="section-title">
              {{ seasons.length > 1 ? $t('title.sections.seasons') : $t('title.sections.episodes') }}
              <span class="count-pill">{{ seasons.length > 1 ? seasons.length : series.volumeCount }}</span>
            </h2>
            <div class="flex items-center gap-2">
              <button
                v-if="activeSeason"
                @click="toggleSeasonWatched(activeSeason)"
                :disabled="actionLoading"
                class="h-8 px-3 rounded-lg bg-card hover:bg-muted border border-border text-xs font-medium transition flex items-center gap-1.5 disabled:opacity-50"
              >
                <Check class="w-3.5 h-3.5" :class="activeSeason.watched === activeSeason.episodes.length ? 'text-muted-foreground' : 'text-emerald-500'" />
                {{ activeSeason.watched === activeSeason.episodes.length ? $t('title.season.markUnwatched') : $t('title.season.markWatched', { season: activeSeason.label }) }}
              </button>
              <button
                @click="sortAscending = !sortAscending"
                class="h-8 px-2.5 rounded-lg bg-card hover:bg-muted border border-border text-xs font-medium transition flex items-center gap-1.5"
                :title="sortAscending ? $t('title.sort.firstToLast') : $t('title.sort.lastToFirst')"
              >
                <ArrowUpDown class="w-3.5 h-3.5 text-muted-foreground" />
                {{ sortAscending ? $t('title.sort.oldestFirst') : $t('title.sort.newestFirst') }}
              </button>
            </div>
          </div>

          <!-- Season picker: each season's poster (TMDB's, or the show's own when it has none) -->
          <div v-if="seasons.length > 1" class="flex gap-3 sm:gap-4 overflow-x-auto no-scrollbar -mx-1 px-1 pt-1 pb-2">
            <button
              v-for="s in seasons"
              :key="s.key"
              type="button"
              @click="activeSeasonKey = s.key"
              :aria-pressed="String(activeSeason?.key === s.key)"
              class="w-28 sm:w-36 flex-shrink-0 text-left group"
            >
              <div
                class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border-2 transition"
                :class="activeSeason?.key === s.key ? 'border-primary ring-2 ring-primary/30' : 'border-transparent group-hover:border-muted-foreground/40'"
              >
                <img
                  :src="seasonPoster(s)"
                  :alt="s.label"
                  loading="lazy"
                  decoding="async"
                  @error="seasonPosterFailed[s.key] = true"
                  class="w-full h-full object-cover"
                  :class="s.offloaded === s.episodes.length ? 'art-offloaded' : activeSeason?.key === s.key ? '' : 'opacity-80 group-hover:opacity-100 transition'"
                />
                <AvailabilityBadge v-if="s.offloaded === s.episodes.length" kind="offloaded" :since="s.episodes[0].offloaded_at" small class="absolute top-2 left-2" />
                <span v-if="s.watched === s.episodes.length" class="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                  <Check class="w-3.5 h-3.5 stroke-[3]" />
                </span>
                <div v-else-if="s.watched" class="absolute bottom-0 inset-x-0 h-1.5 bg-black/50">
                  <div class="h-full bg-primary" :style="{ width: `${(s.watched / s.episodes.length) * 100}%` }" />
                </div>
              </div>
              <p
                class="mt-2 text-sm font-semibold truncate transition"
                :class="activeSeason?.key === s.key ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'"
              >{{ s.label }}</p>
              <p class="text-xs text-muted-foreground">
                {{ s.watched && s.watched < s.episodes.length ? $t('title.season.episodesWatched', { watched: s.watched, count: s.episodes.length }) : $t('title.season.episodes', { count: s.episodes.length }) }}<template v-if="s.offloaded && s.offloaded < s.episodes.length"> · {{ $t('title.season.offloaded', { count: s.offloaded }) }}</template>
              </p>
            </button>
          </div>

          <!-- Episodes of the chosen season -->
          <div v-if="activeSeason" class="flex flex-col divide-y divide-border/60 rounded-2xl border border-border bg-card/40 overflow-hidden">
            <div
              v-for="ep in seasonEpisodes"
              :key="ep.id"
              class="group flex gap-3 sm:gap-5 p-3 sm:p-4 hover:bg-muted/30 transition"
              :class="ep.id === series.nextVolume?.id ? 'bg-primary/5' : ''"
            >
              <!-- Still -->
              <button
                type="button"
                @click="openVolumeReader(ep)"
                class="relative w-32 sm:w-56 lg:w-64 aspect-video self-start rounded-lg overflow-hidden bg-muted flex-shrink-0"
                :aria-label="$t('title.episode.play', { title: ep.title })"
              >
                <img
                  :src="stillFailed[ep.id] ? volumeCoverUrl(ep, 720) : stillUrl(ep)"
                  :alt="''"
                  loading="lazy"
                  decoding="async"
                  @error="stillFailed[ep.id] = true"
                  class="w-full h-full object-cover"
                  :class="ep.offloaded_at ? 'art-offloaded' : isSkipped(ep) ? 'opacity-45 grayscale' : ''"
                />
                <AvailabilityBadge v-if="ep.offloaded_at" kind="offloaded" :since="ep.offloaded_at" small class="absolute top-2 left-2" />
                <div v-else class="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                  <div class="w-11 h-11 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xl">
                    <Play class="w-5 h-5 fill-current ml-0.5" />
                  </div>
                </div>
                <span v-if="ep.is_finished" class="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                  <Check class="w-3.5 h-3.5 stroke-[3]" />
                </span>
                <div v-if="ep.progress_percent > 0 && !ep.is_finished" class="absolute bottom-0 inset-x-0 h-1.5 bg-black/50">
                  <div class="h-full bg-primary" :style="{ width: `${ep.progress_percent}%` }" />
                </div>
              </button>

              <!-- Episode info -->
              <div class="flex-1 min-w-0 flex flex-col gap-1.5">
                <div class="flex items-start justify-between gap-3">
                  <h3 class="text-sm sm:text-base font-semibold text-foreground">
                    <span v-if="episodeNumber(ep)" class="text-muted-foreground font-mono mr-1">{{ episodeNumber(ep) }}.</span>
                    <button type="button" @click="openVolumeReader(ep)" class="hover:underline text-left">{{ ep.title }}</button>
                  </h3>
                  <span v-if="ep.duration" class="text-xs text-muted-foreground font-mono flex-shrink-0 mt-0.5">{{ formatLength(ep.duration) }}</span>
                </div>

                <p class="text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span v-if="ep.id === series.nextVolume?.id && !ep.is_finished" class="px-1.5 py-0.5 rounded bg-primary text-primary-foreground font-semibold">{{ $t('title.status.upNext') }}</span>
                  <span v-if="ep.offloaded_at" class="text-muted-foreground font-medium">{{ $t('title.status.offloaded') }}</span>
                  <span v-if="ep.is_finished" class="text-emerald-500 font-semibold">{{ $t('title.status.watched') }}<template v-if="ep.progress_updated_at"> · {{ formatDate(ep.progress_updated_at) }}</template></span>
                  <span v-else-if="isSkipped(ep)" class="text-sky-500 font-semibold">{{ $t('title.status.skipped') }}</span>
                  <span v-else-if="hasStarted(ep)" class="text-primary font-medium font-mono">{{ positionLabel(ep, true) }}</span>
                </p>

                <p v-if="episodeOverview(ep)" class="text-sm text-muted-foreground leading-relaxed line-clamp-3">{{ episodeOverview(ep) }}</p>

                <div class="mt-auto pt-1 flex items-center gap-1.5">
                  <button
                    @click="toggleVolumeReadStatus(ep)"
                    class="ep-btn"
                    :title="ep.is_finished ? $t('title.episode.markUnwatched') : typed('markAs')"
                    :aria-label="ep.is_finished ? $t('title.episode.markUnwatched') : typed('markAs')"
                  >
                    <CheckCircle2 v-if="ep.is_finished" class="w-4 h-4 text-emerald-500" />
                    <Check v-else class="w-4 h-4" />
                  </button>
                  <button
                    v-if="!ep.is_finished"
                    @click="toggleVolumeSkipped(ep)"
                    class="ep-btn"
                    :class="isSkipped(ep) ? '!border-sky-500/50 !text-sky-500' : ''"
                    :title="isSkipped(ep) ? $t('title.skip.skippedHint') : typed('skipThis')"
                    :aria-label="isSkipped(ep) ? typed('unskipUnit') : typed('skipUnit')"
                  >
                    <FastForward class="w-4 h-4" />
                  </button>
                  <button
                    v-if="!ep.offloaded_at && downloads.canDownload(ep)"
                    @click="toggleVolumeDownload(ep)"
                    class="ep-btn"
                    :title="downloadLabel(ep)"
                    :aria-label="downloadLabel(ep)"
                  >
                    <CheckCircle2 v-if="downloads.isDownloaded(ep.id)" class="w-4 h-4 text-emerald-500" />
                    <Loader2 v-else-if="downloads.isDownloading(ep.id)" class="w-4 h-4 animate-spin" />
                    <Download v-else class="w-4 h-4" />
                  </button>
                  <button
                    v-if="customizationStore.ratings.showPersonal"
                    @click="openRating(ep)"
                    class="ep-btn gap-1 !w-auto px-2"
                    :title="ep.user_rating ? $t('title.rating.youRated', { rating: $n(ep.user_rating) }) : typed('rateInHeader')"
                    :aria-label="typed('rateThis')"
                  >
                    <Star class="w-4 h-4" :class="ep.user_rating ? 'text-amber-400 fill-amber-400' : ''" />
                    <span v-if="ep.user_rating" class="text-xs font-semibold text-foreground">{{ $n(ep.user_rating) }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- ─── A movie collection (Shrek, Star Wars…): its films in order ──────────── -->
        <section v-else-if="isMovieCollection" class="flex flex-col gap-4">
          <div class="flex items-center justify-between gap-3">
            <h2 class="section-title">
              {{ $t('common.mediaTypes.movie') }}
              <span class="count-pill">{{ collectionMissingCount ? $t('title.collection.countOf', { owned: series.volumeCount, total: collectionRows.length }) : series.volumeCount }}</span>
            </h2>
            <button
              @click="sortAscending = !sortAscending"
              class="h-8 px-2.5 rounded-lg bg-card hover:bg-muted border border-border text-xs font-medium transition flex items-center gap-1.5"
              :title="sortAscending ? $t('title.sort.firstToLast') : $t('title.sort.lastToFirst')"
            >
              <ArrowUpDown class="w-3.5 h-3.5 text-muted-foreground" />
              {{ sortAscending ? $t('title.sort.oldestFirst') : $t('title.sort.newestFirst') }}
            </button>
          </div>

          <!-- Posters, like the shelf: a film opens its own page, the play button starts it -->
          <div class="grid grid-cols-2 min-[480px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-x-4 gap-y-6">
            <template v-for="({ kind, film, part, key }) in collectionRows" :key="key">
              <div v-if="kind === 'film'" class="group flex flex-col min-w-0">
                <router-link
                  :to="`/title/${film.id}`"
                  class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border group-hover:border-muted-foreground/40 transition"
                >
                  <img :src="volumeCoverUrl(film, 480)" :alt="film.title" loading="lazy" decoding="async" class="w-full h-full object-cover" :class="film.offloaded_at ? 'art-offloaded' : ''" />
                  <AvailabilityBadge v-if="film.offloaded_at" kind="offloaded" :since="film.offloaded_at" small class="absolute top-2 left-2" />
                  <span v-if="film.is_finished" class="absolute top-2 right-2 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow">
                    <Check class="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                  <span
                    v-else-if="film.id === series.nextVolume?.id"
                    class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-primary text-primary-foreground text-[11px] font-semibold shadow"
                  >{{ $t('title.status.upNext') }}</span>
                  <div v-if="film.progress_percent > 0 && !film.is_finished" class="absolute bottom-0 inset-x-0 h-1.5 bg-black/50">
                    <div class="h-full bg-primary" :style="{ width: `${film.progress_percent}%` }" />
                  </div>
                  <div v-if="!film.offloaded_at" class="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition flex items-center justify-center">
                    <button
                      type="button"
                      @click.prevent.stop="openVolumeReader(film)"
                      class="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xl active:scale-95 transition"
                      :aria-label="film.is_finished ? $t('title.collection.watchAgain', { title: film.title }) : (hasStarted(film) ? $t('title.collection.resume', { title: film.title }) : $t('title.collection.play', { title: film.title }))"
                    >
                      <Play class="w-5 h-5 fill-current ml-0.5" />
                    </button>
                  </div>
                </router-link>
                <router-link :to="`/title/${film.id}`" class="mt-2 text-sm font-medium text-foreground line-clamp-2 hover:underline">{{ film.title }}</router-link>
                <p class="text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5">
                  <span v-if="yearOf(film)">{{ yearOf(film) }}</span>
                  <span v-if="yearOf(film) && film.duration">·</span>
                  <span v-if="film.duration">{{ formatLength(film.duration) }}</span>
                  <span v-if="film.user_rating" class="inline-flex items-center gap-0.5 text-foreground font-semibold">
                    <Star class="w-3 h-3 text-amber-400 fill-amber-400" />{{ $n(film.user_rating) }}
                  </span>
                </p>
              </div>
              <!-- A film this server has never had: grey, dashed, requestable (unlike an
                   offloaded one, which keeps its colour and your history) -->
              <div v-else class="flex flex-col min-w-0">
                <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border-2 border-dashed border-muted-foreground/30">
                  <img v-if="part.posterUrl" :src="part.posterUrl" :alt="part.title" loading="lazy" class="w-full h-full object-cover art-not-owned" />
                  <div v-else class="w-full h-full flex items-center justify-center text-2xl font-semibold text-muted-foreground/50">{{ initials(part.title) }}</div>
                  <span v-if="part.upcoming" class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-white text-[11px] font-semibold">{{ $t('title.collection.comingSoon') }}</span>
                  <AvailabilityBadge v-else kind="not-owned" small class="absolute top-2 left-2" />
                </div>
                <p class="mt-2 text-sm font-medium text-muted-foreground line-clamp-2">{{ part.title }}</p>
                <p v-if="part.releaseDate" class="text-xs text-muted-foreground">{{ part.releaseDate.slice(0, 4) }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <MissingFilmAction :part="part" compact />
                  <AddToListButton :payload="partListPayload(part)" category="movies" compact />
                </div>
              </div>
            </template>
          </div>
        </section>

        <!-- ─── Volumes / books / films in a collection ─────────────────────────────── -->
        <section v-else-if="!isSingle" class="flex flex-col gap-4">
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 class="section-title">
              {{ vocab.units }}
              <span class="count-pill">{{ filteredVolumes.length }}</span>
            </h2>

            <!-- Filter, order and layout. On a phone the status tabs collapse into a sheet button. -->
            <div class="flex items-center justify-between sm:justify-end gap-2">
              <button
                type="button"
                @click="showFilterSheet = true"
                class="sm:hidden h-9 min-w-0 flex-1 px-3 rounded-lg bg-card hover:bg-muted text-foreground border border-border text-xs font-medium transition flex items-center gap-1.5 active:scale-95"
                :class="activeFilterTab !== 'all' ? '!border-primary/60 bg-primary/5' : ''"
                aria-haspopup="dialog"
                :aria-label="$t('title.filter.label', { label: activeFilterLabel })"
              >
                <ListFilter class="w-3.5 h-3.5 flex-shrink-0 text-muted-foreground" />
                <span class="truncate">{{ activeFilterLabel }}</span>
                <span class="font-mono text-[11px] opacity-75 flex-shrink-0">({{ activeFilterCount }})</span>
                <ChevronDown class="w-3.5 h-3.5 ml-auto flex-shrink-0 text-muted-foreground" />
              </button>

              <div class="hidden sm:flex items-center bg-muted/50 p-0.5 rounded-lg border border-border overflow-x-auto no-scrollbar max-w-full">
                <button
                  v-for="tab in filterTabs"
                  :key="tab.id"
                  @click="activeFilterTab = tab.id"
                  :aria-pressed="String(activeFilterTab === tab.id)"
                  :class="[
                    'h-[22px] px-2.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 flex-shrink-0',
                    activeFilterTab === tab.id
                      ? 'bg-background text-foreground shadow-sm font-semibold'
                      : 'text-muted-foreground hover:text-foreground'
                  ]"
                >
                  <span>{{ tab.label }}</span>
                  <span class="font-mono text-[11px] opacity-75">({{ tab.count }})</span>
                </button>
              </div>

              <div class="flex items-center gap-1.5 flex-shrink-0">
                <button
                  @click="sortAscending = !sortAscending"
                  class="h-9 sm:h-7 px-2.5 rounded-lg bg-card hover:bg-muted text-foreground border border-border text-xs font-medium transition flex items-center gap-1.5 active:scale-95"
                  :title="sortAscending ? $t('title.sort.firstToLast') : $t('title.sort.lastToFirst')"
                >
                  <ArrowUpDown class="w-3 h-3 text-muted-foreground" />
                  <span class="font-mono text-xs">{{ sortAscending ? '1 → N' : 'N → 1' }}</span>
                </button>
                <!-- Same outer height as the order button: 2px border + 2px padding + button. -->
                <div class="h-9 sm:h-7 flex items-center bg-muted/50 p-0.5 rounded-lg border border-border" role="group" :aria-label="$t('title.layout.label')">
                  <button
                    :aria-label="$t('title.layout.grid')"
                    :aria-pressed="String(viewLayout === 'grid')"
                    @click="viewLayout = 'grid'"
                    :class="['h-full aspect-square rounded-md transition flex items-center justify-center', viewLayout === 'grid' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground']"
                    :title="$t('title.layout.grid')"
                  >
                    <LayoutGrid class="w-3.5 h-3.5" />
                  </button>
                  <button
                    :aria-label="$t('title.layout.list')"
                    :aria-pressed="String(viewLayout === 'list')"
                    @click="viewLayout = 'list'"
                    :class="['h-full aspect-square rounded-md transition flex items-center justify-center', viewLayout === 'list' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground']"
                    :title="$t('title.layout.list')"
                  >
                    <List class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>

        <div
          v-if="filteredVolumes.length === 0"
          class="py-16 text-center border border-dashed border-border rounded-2xl bg-card/30"
        >
          <BookX class="w-10 h-10 text-muted-foreground/60 mx-auto mb-2" />
          <h3 class="text-sm font-semibold text-foreground">{{ $t('title.filter.emptyTitle') }}</h3>
          <p class="text-xs text-muted-foreground mt-1">{{ typed('emptyHint') }}</p>
        </div>

        <!-- Grid layout -->
        <div
          v-else-if="viewLayout === 'grid'"
          class="poster-grid gap-4"
        >
          <div
            v-for="vol in filteredVolumes"
            :key="vol.id"
            class="group relative flex flex-col bg-card border border-border hover:border-muted-foreground/30 rounded-2xl p-3 transition-all hover:shadow-md"
          >
            <div
              @click="openEntry(vol)"
              class="relative w-full aspect-[2/3] rounded-xl overflow-hidden bg-muted/50 border border-border/60 cursor-pointer"
            >
              <img
                :src="volumeCoverUrl(vol)"
                :alt="vol.title"
                loading="lazy"
                class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                :class="vol.offloaded_at ? 'art-offloaded' : isSkipped(vol) ? 'opacity-45 grayscale' : ''"
              />
              <AvailabilityBadge v-if="vol.offloaded_at" kind="offloaded" :since="vol.offloaded_at" small class="absolute bottom-2 left-2 z-10" />

              <div class="absolute top-2 left-2 z-10 pointer-events-none">
                <span
                  v-if="vol.volume != null"
                  class="inline-flex items-center px-2 py-0.5 rounded-md bg-background/90 text-foreground backdrop-blur-md text-[12px] font-mono font-bold border border-border/80 shadow-sm"
                >
                  {{ entryLabel(vol) }}
                </span>
              </div>

              <div class="absolute top-2 right-2 z-10 pointer-events-none">
                <span
                  v-if="vol.is_finished"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500 text-white text-[11px] font-bold shadow-md"
                >
                  <Check class="w-3 h-3 stroke-[3]" /> {{ vocab.done }}
                </span>
                <span
                  v-else-if="isSkipped(vol)"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500 text-white text-[11px] font-bold shadow-md"
                >
                  <FastForward class="w-3 h-3" /> {{ $t('title.status.skipped') }}
                </span>
                <span
                  v-else-if="vol.progress_percent > 0"
                  class="inline-flex items-center px-1.5 py-0.5 rounded-md bg-primary text-primary-foreground text-[11px] font-mono font-bold shadow-md"
                >
                  {{ percent(vol.progress_percent) }}
                </span>
                <span
                  v-else
                  class="inline-flex items-center px-1.5 py-0.5 rounded-md bg-black/60 text-zinc-300 text-[11px] font-medium backdrop-blur-sm"
                >
                  {{ $t('title.status.new') }}
                </span>
              </div>

              <div class="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <div class="w-12 h-12 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-xl transform scale-90 group-hover:scale-100 transition-transform">
                  <Play v-if="(isTimeBasedType || hasStarted(vol)) && !vol.is_finished" class="w-5 h-5 fill-current ml-0.5" />
                  <Book v-else-if="!vol.is_finished" class="w-5 h-5" />
                  <BookOpen v-else class="w-5 h-5" />
                </div>
              </div>

              <div v-if="vol.progress_percent > 0 || vol.is_finished" class="absolute bottom-0 inset-x-0 h-1.5 bg-background/80">
                <div
                  class="h-full transition-all"
                  :class="vol.is_finished ? 'bg-emerald-500' : 'bg-primary'"
                  :style="{ width: `${vol.is_finished ? 100 : vol.progress_percent}%` }"
                />
              </div>
            </div>

            <div class="mt-3 flex flex-col flex-1">
              <h3
                @click="openEntry(vol)"
                class="text-xs font-semibold text-foreground truncate cursor-pointer hover:underline"
                :title="vol.title"
              >
                {{ vol.title }}
              </h3>

              <div class="mt-1 flex items-center justify-between text-[12px] text-muted-foreground">
                <span class="font-mono" :class="lengthLabel(vol) === vol.format ? 'uppercase' : ''">{{ lengthLabel(vol) }}</span>

                <span v-if="vol.is_finished" class="text-emerald-500 font-semibold flex items-center gap-0.5">
                  <Check class="w-3 h-3" /> {{ $t('title.status.done') }}
                </span>
                <span v-else-if="isSkipped(vol)" class="text-sky-500 font-semibold flex items-center gap-0.5">
                  <FastForward class="w-3 h-3" /> {{ $t('title.status.skipped') }}
                </span>
                <span v-else-if="hasStarted(vol)" class="text-primary font-mono font-medium">
                  {{ positionLabel(vol) }}
                </span>
                <span v-else class="text-muted-foreground/80">
                  {{ $t('title.status.new') }}
                </span>
              </div>

              <!-- Actions: on a phone the main button plus a "⋯" sheet; wider cards add icon buttons. -->
              <div class="mt-auto pt-2.5 flex flex-col gap-1.5 border-t border-border/50">
                <div class="flex items-center gap-1.5">
                  <button
                    @click="openVolumeReader(vol)"
                    class="flex-1 min-w-0 h-9 sm:h-8 rounded-lg bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground text-xs font-semibold transition flex items-center justify-center gap-1 active:scale-95"
                  >
                    <Book v-if="!vol.is_finished && !hasStarted(vol)" class="w-3.5 h-3.5 flex-shrink-0" />
                    <BookOpen v-else class="w-3.5 h-3.5 flex-shrink-0" />
                    <span class="truncate">{{ vol.is_finished ? $t('title.volume.again') : (hasStarted(vol) ? $t('common.resume') : vocab.verb) }}</span>
                  </button>
                  <button
                    @click="openVolumeSheet(vol)"
                    class="sm:hidden w-9 h-9 flex-shrink-0 rounded-lg border border-border hover:bg-muted text-muted-foreground flex items-center justify-center transition active:scale-95"
                    :aria-label="$t('title.volume.moreFor', { label: entryLabel(vol) })"
                    aria-haspopup="dialog"
                  >
                    <MoreHorizontal class="w-4 h-4" />
                  </button>
                </div>

                <div class="hidden sm:grid grid-flow-col auto-cols-fr gap-1.5">
                  <button :aria-label="vol.is_finished ? $t('title.volume.markNotStarted') : typed('markAs')"
                    @click="toggleVolumeReadStatus(vol)"
                    class="h-8 min-w-0 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition active:scale-95"
                    :title="vol.is_finished ? $t('title.volume.markNotStarted') : typed('markAs')"
                  >
                    <BookCheck v-if="vol.is_finished" class="w-4 h-4 text-emerald-500" />
                    <Book v-else class="w-4 h-4" />
                  </button>

                  <button v-if="!vol.is_finished" :aria-label="isSkipped(vol) ? typed('unskipUnit') : typed('skipUnit')"
                    @click="toggleVolumeSkipped(vol)"
                    class="h-8 min-w-0 rounded-lg border hover:bg-muted flex items-center justify-center transition active:scale-95"
                    :class="isSkipped(vol) ? 'border-sky-500/50 text-sky-500' : 'border-border text-muted-foreground hover:text-foreground'"
                    :title="isSkipped(vol) ? $t('title.skip.skippedHint') : typed('skipThis')"
                  >
                    <FastForward class="w-3.5 h-3.5" />
                  </button>

                  <button :aria-label="$t('title.bookmarks.title')"
                    @click="openBookmarks(vol)"
                    class="h-8 min-w-0 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition active:scale-95"
                    :title="$t('title.bookmarks.title')"
                  >
                    <Bookmark class="w-3.5 h-3.5" />
                  </button>

                  <button v-if="downloads.canDownload(vol)" :aria-label="downloadLabel(vol)"
                    @click="toggleVolumeDownload(vol)"
                    class="h-8 min-w-0 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center transition active:scale-95"
                    :title="downloadLabel(vol)"
                  >
                    <CheckCircle2 v-if="downloads.isDownloaded(vol.id)" class="w-3.5 h-3.5 text-emerald-500" />
                    <Loader2 v-else-if="downloads.isDownloading(vol.id)" class="w-3.5 h-3.5 animate-spin" />
                    <Download v-else class="w-3.5 h-3.5" />
                  </button>

                  <!-- Rate: the stars themselves are in the header -->
                  <button v-if="customizationStore.ratings.showPersonal" :aria-label="typed('rateThis')"
                    @click="openRating(vol)"
                    class="h-8 min-w-0 rounded-lg border border-border hover:bg-muted text-muted-foreground hover:text-foreground flex items-center justify-center gap-0.5 transition active:scale-95 text-[12px] font-semibold"
                    :title="vol.user_rating ? $t('title.rating.youRated', { rating: $n(vol.user_rating) }) : typed('rateInHeader')"
                  >
                    <Star class="w-3.5 h-3.5 flex-shrink-0" :class="vol.user_rating ? 'text-amber-400 fill-amber-400' : ''" />
                    <span v-if="vol.user_rating" class="text-foreground">{{ $n(vol.user_rating) }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- List layout -->
        <div v-else class="flex flex-col gap-2.5">
          <div
            v-for="vol in filteredVolumes"
            :key="vol.id"
            class="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-3.5 rounded-2xl bg-card hover:bg-muted/40 border border-border hover:border-muted-foreground/30 transition-all shadow-sm"
          >
            <div class="flex items-center gap-4 min-w-0">
              <div
                @click="openEntry(vol)"
                class="relative w-14 h-20 rounded-xl overflow-hidden bg-muted/50 border border-border/70 flex-shrink-0 cursor-pointer group-hover:shadow-md transition"
              >
                <img
                  :src="volumeCoverUrl(vol)"
                  :alt="vol.title"
                  loading="lazy"
                  class="w-full h-full object-cover"
                  :class="vol.offloaded_at ? 'art-offloaded' : isSkipped(vol) ? 'opacity-45 grayscale' : ''"
                />
                <div
                  v-if="vol.is_finished"
                  class="absolute inset-0 bg-black/40 flex items-center justify-center"
                >
                  <BookCheck class="w-5 h-5 text-emerald-400" />
                </div>
              </div>

              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2 flex-wrap">
                  <span
                    v-if="vol.volume != null"
                    class="text-xs font-mono font-bold bg-primary/10 text-primary border border-primary/20 rounded-md px-2 py-0.5 flex-shrink-0"
                  >
                    {{ entryLabel(vol) }}
                  </span>
                  <h3
                    @click="openEntry(vol)"
                    class="text-sm font-semibold text-foreground truncate cursor-pointer hover:underline"
                    :title="vol.title"
                  >
                    {{ vol.title }}
                  </h3>
                </div>

                <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span class="font-mono" :class="lengthLabel(vol) === vol.format ? 'uppercase' : ''">{{ lengthLabel(vol) }}</span>
                  <span v-if="vol.file_size" class="font-mono">{{ formatFileSize(vol.file_size) }}</span>

                  <span v-if="vol.is_finished" class="text-emerald-500 font-semibold flex items-center gap-1">
                    <BookCheck class="w-3.5 h-3.5" />
                    <span>{{ $t('title.status.finished') }}</span>
                    <span v-if="vol.progress_updated_at" class="text-muted-foreground font-normal ml-1">
                      ({{ formatDate(vol.progress_updated_at) }})
                    </span>
                  </span>
                  <span v-else-if="isSkipped(vol)" class="text-sky-500 font-medium flex items-center gap-1">
                    <FastForward class="w-3.5 h-3.5" />
                    <span>{{ $t('title.status.skipped') }}</span>
                  </span>
                  <span v-else-if="hasStarted(vol)" class="text-primary font-medium flex items-center gap-1">
                    <BookOpen class="w-3.5 h-3.5" />
                    <span>{{ $t('title.position.withPercent', { position: positionLabel(vol, true), percent: percent(vol.progress_percent || 0) }) }}</span>
                    <span v-if="vol.progress_updated_at" class="text-muted-foreground font-normal ml-1">
                      · {{ formatDate(vol.progress_updated_at) }}
                    </span>
                  </span>
                  <span v-else class="text-muted-foreground/80 flex items-center gap-1">
                    <Book class="w-3.5 h-3.5" />
                    <span>{{ $t('title.status.notStarted') }}</span>
                  </span>
                </div>

                <div v-if="vol.progress_percent > 0 || vol.is_finished" class="mt-2 max-w-md h-1.5 bg-muted rounded-full overflow-hidden">
                  <div
                    class="h-full rounded-full transition-all"
                    :class="vol.is_finished ? 'bg-emerald-500' : 'bg-primary'"
                    :style="{ width: `${vol.is_finished ? 100 : vol.progress_percent}%` }"
                  />
                </div>
              </div>
            </div>

            <!-- Right: Actions. On a phone: the main button across the row and a "⋯" sheet. -->
            <div class="flex items-center gap-2 w-full sm:w-auto sm:self-center flex-shrink-0">
              <button
                @click="openVolumeReader(vol)"
                class="flex-1 sm:flex-none justify-center h-10 sm:h-9 px-4 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90 text-sm sm:text-xs font-semibold transition active:scale-95 flex items-center gap-1.5 shadow-sm"
              >
                <Play v-if="(isTimeBasedType || hasStarted(vol)) && !vol.is_finished" class="w-3.5 h-3.5 fill-current" />
                <Book v-else-if="!vol.is_finished" class="w-3.5 h-3.5" />
                <BookOpen v-else class="w-3.5 h-3.5" />
                <span>{{ vol.is_finished ? typed('again') : (hasStarted(vol) ? $t('common.resume') : vocab.verb) }}</span>
              </button>

              <button
                @click="openVolumeSheet(vol)"
                class="sm:hidden w-10 h-10 flex-shrink-0 rounded-xl border border-border hover:bg-muted text-muted-foreground flex items-center justify-center transition active:scale-95"
                :aria-label="$t('title.volume.moreFor', { label: entryLabel(vol) })"
                aria-haspopup="dialog"
              >
                <MoreHorizontal class="w-4 h-4" />
              </button>

              <button
                @click="toggleVolumeReadStatus(vol)"
                class="hidden sm:flex h-9 px-3 rounded-xl border border-border hover:bg-muted text-foreground text-xs font-medium transition active:scale-95 items-center gap-1.5"
                :title="vol.is_finished ? $t('title.volume.markNotStarted') : typed('markAs')"
              >
                <BookCheck v-if="vol.is_finished" class="w-4 h-4 text-emerald-500" />
                <Book v-else class="w-4 h-4 text-muted-foreground" />
                <span class="hidden md:inline">{{ vol.is_finished ? $t('title.volume.markNotStartedShort') : typed('markDone') }}</span>
              </button>

              <button v-if="!vol.is_finished" :aria-label="isSkipped(vol) ? typed('unskipUnit') : typed('skipUnit')"
                @click="toggleVolumeSkipped(vol)"
                class="hidden sm:flex h-9 px-3 rounded-xl border hover:bg-muted text-xs font-medium transition active:scale-95 items-center gap-1.5"
                :class="isSkipped(vol) ? 'border-sky-500/50 text-sky-500' : 'border-border text-foreground'"
                :title="isSkipped(vol) ? $t('title.skip.skippedHint') : typed('skipThis')"
              >
                <FastForward class="w-4 h-4" :class="isSkipped(vol) ? '' : 'text-muted-foreground'" />
                <span class="hidden md:inline">{{ isSkipped(vol) ? $t('title.skip.unskip') : $t('title.skip.skip') }}</span>
              </button>

              <button :aria-label="$t('title.bookmarks.title')"
                @click="openBookmarks(vol)"
                class="hidden sm:flex w-9 h-9 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground items-center justify-center transition active:scale-95"
                :title="$t('title.bookmarks.title')"
              >
                <Bookmark class="w-4 h-4" />
              </button>

              <button v-if="downloads.canDownload(vol)" :aria-label="downloadLabel(vol)"
                @click="toggleVolumeDownload(vol)"
                class="hidden sm:flex w-9 h-9 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground items-center justify-center transition active:scale-95"
                :title="downloadLabel(vol)"
              >
                <CheckCircle2 v-if="downloads.isDownloaded(vol.id)" class="w-4 h-4 text-emerald-500" />
                <Loader2 v-else-if="downloads.isDownloading(vol.id)" class="w-4 h-4 animate-spin" />
                <Download v-else class="w-4 h-4" />
              </button>

              <!-- Rate: the stars themselves are in the header -->
              <button v-if="customizationStore.ratings.showPersonal" :aria-label="typed('rateThis')"
                @click="openRating(vol)"
                class="hidden sm:flex h-9 min-w-9 px-2 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground items-center justify-center gap-1 transition active:scale-95 text-xs font-semibold"
                :title="vol.user_rating ? $t('title.rating.youRated', { rating: $n(vol.user_rating) }) : typed('rateInHeader')"
              >
                <Star class="w-4 h-4" :class="vol.user_rating ? 'text-amber-400 fill-amber-400' : ''" />
                <span v-if="vol.user_rating" class="text-foreground">{{ $n(vol.user_rating) }}</span>
              </button>
            </div>
          </div>
        </div>
        </section>

        <!-- ─── The rest of a movie's collection (Star Wars…), owned or not ────────── -->
        <section v-if="moreInEntries.length" class="flex flex-col gap-4">
          <div class="flex items-center justify-between gap-3">
            <h2 class="section-title">{{ $t('title.collection.moreIn', { name: moreInName }) }}</h2>
            <router-link
              v-if="collection"
              :to="{ path: `/series/${encodeURIComponent(collection.name)}`, query: { library: collection.libraryId, type: collection.mediaType } }"
              class="text-sm font-medium text-primary hover:underline flex items-center gap-1 flex-shrink-0"
            >
              {{ $t('title.collection.viewAll', { count: collection.volumeCount }) }}
              <ChevronRight class="w-4 h-4" />
            </router-link>
          </div>
          <div class="flex gap-4 overflow-x-auto no-scrollbar -mx-1 px-1 pb-2">
            <template v-for="entry in moreInEntries" :key="entry.key">
              <router-link v-if="entry.to" :to="entry.to" class="w-36 sm:w-44 flex-shrink-0 group">
                <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border group-hover:border-muted-foreground/40 transition">
                  <img :src="entry.cover" :alt="entry.title" loading="lazy" class="w-full h-full object-cover" :class="entry.offloaded ? 'art-offloaded' : ''" />
                  <AvailabilityBadge v-if="entry.offloaded" kind="offloaded" :since="typeof entry.offloaded === 'string' ? entry.offloaded : null" small class="absolute top-2 left-2" />
                </div>
                <p class="mt-2 text-sm font-medium text-foreground line-clamp-2">{{ entry.title }}</p>
                <p class="text-xs text-muted-foreground">
                  {{ entry.year }}<span v-if="entry.finished" class="text-emerald-500 font-semibold"><template v-if="entry.year"> · </template>{{ vocab.done }}</span>
                </p>
              </router-link>
              <!-- A film this server has never had -->
              <div v-else class="w-36 sm:w-44 flex-shrink-0">
                <div class="relative aspect-[2/3] rounded-xl overflow-hidden bg-muted border-2 border-dashed border-muted-foreground/30">
                  <img v-if="entry.part.posterUrl" :src="entry.part.posterUrl" :alt="entry.title" loading="lazy" class="w-full h-full object-cover art-not-owned" />
                  <div v-else class="w-full h-full flex items-center justify-center text-2xl font-semibold text-muted-foreground/50">{{ initials(entry.title) }}</div>
                  <span v-if="entry.part.upcoming" class="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/70 text-white text-[11px] font-semibold">{{ $t('title.collection.comingSoon') }}</span>
                  <AvailabilityBadge v-else kind="not-owned" small class="absolute top-2 left-2" />
                </div>
                <p class="mt-2 text-sm font-medium text-muted-foreground line-clamp-2">{{ entry.title }}</p>
                <p v-if="entry.year" class="text-xs text-muted-foreground">{{ entry.year }}</p>
                <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <MissingFilmAction :part="entry.part" compact />
                  <AddToListButton :payload="partListPayload(entry.part)" category="movies" compact />
                </div>
              </div>
            </template>
          </div>
        </section>

        <!-- ─── Cast & crew ─────────────────────────────────────────────────────────── -->
        <section v-if="people.length" class="flex flex-col gap-4">
          <h2 class="section-title">
            <Users class="w-5 h-5 text-muted-foreground" />
            {{ $t('title.sections.castCrew') }}
          </h2>
          <div class="flex gap-4 overflow-x-auto no-scrollbar -mx-1 px-1 pb-2">
            <div v-for="person in people" :key="person.key" class="w-28 sm:w-32 flex-shrink-0">
              <div class="aspect-[2/3] rounded-xl overflow-hidden bg-muted border border-border flex items-center justify-center">
                <img v-if="person.photo" :src="person.photo" :alt="person.name" loading="lazy" class="w-full h-full object-cover" />
                <span v-else class="text-2xl font-semibold text-muted-foreground/70">{{ initials(person.name) }}</span>
              </div>
              <p class="mt-2 text-sm font-semibold text-foreground leading-tight line-clamp-2">{{ person.name }}</p>
              <p v-if="person.role" class="mt-0.5 text-xs text-muted-foreground leading-snug line-clamp-2">{{ person.role }}</p>
            </div>
          </div>
        </section>

        <!-- ─── Extras: trailers, featurettes, behind the scenes (never on the shelf) ─── -->
        <section v-if="extrasList.length" class="flex flex-col gap-4">
          <h2 class="section-title">
            <Clapperboard class="w-5 h-5 text-muted-foreground" />
            {{ $t('title.sections.extras') }}
            <span class="count-pill">{{ extrasList.length }}</span>
          </h2>
          <div class="flex gap-4 overflow-x-auto no-scrollbar -mx-1 px-1 pb-2">
            <button
              v-for="extra in extrasList"
              :key="extra.id"
              type="button"
              @click="openVolumeReader(extra)"
              class="group w-60 sm:w-72 flex-shrink-0 text-left"
            >
              <div class="relative aspect-video rounded-xl overflow-hidden bg-muted border border-border">
                <img :src="volumeCoverUrl(extra, 720)" :alt="''" loading="lazy" class="w-full h-full object-cover" />
                <div class="absolute inset-0 flex items-center justify-center bg-black/25 opacity-80 group-hover:opacity-100 transition">
                  <Play class="w-7 h-7 text-white fill-current" />
                </div>
              </div>
              <p class="mt-2 text-sm font-semibold text-foreground line-clamp-2">{{ extra.title }}</p>
              <p class="text-xs text-muted-foreground mt-0.5">{{ extraTypeLabel(extra.extra_type) }}<template v-if="extra.duration"> · {{ formatLength(extra.duration) }}</template></p>
            </button>
          </div>
        </section>

        <!-- ─── The file itself ─────────────────────────────────────────────────────── -->
        <section v-if="mediaFacts.length" class="flex flex-col gap-4">
          <h2 class="section-title">
            <Info class="w-5 h-5 text-muted-foreground" />
            {{ isSingle ? $t('title.sections.mediaInfo') : $t('title.nav.details') }}
          </h2>
          <dl class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-4 rounded-2xl border border-border bg-card/40 p-4 sm:p-5">
            <div v-for="fact in mediaFacts" :key="fact.label" class="min-w-0">
              <dt class="text-xs text-muted-foreground">{{ fact.label }}</dt>
              <dd class="text-sm text-foreground font-medium mt-0.5 break-words">{{ fact.value }}</dd>
            </div>
          </dl>
        </section>
      </div>
  </main>

    </div>

    <!-- Status filter on a phone, as a bottom sheet -->
    <Teleport to="body">
      <Transition name="sheet" :duration="260">
        <div
          v-if="showFilterSheet"
          class="fixed inset-0 z-[60] bg-black/50 flex items-end"
          @click.self="showFilterSheet = false"
          @keydown.esc="showFilterSheet = false"
        >
          <div
            role="dialog"
            aria-modal="true"
            :aria-label="typed('showUnits')"
            class="sheet-panel w-full rounded-t-2xl border-t border-border bg-card shadow-2xl px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <div class="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
            <p class="px-2 pb-2 text-sm font-semibold text-foreground border-b border-border/60">{{ typed('showUnits') }}</p>
            <div class="flex flex-col py-1.5">
              <button
                v-for="tab in filterTabs"
                :key="tab.id"
                type="button"
                class="sheet-item"
                :class="activeFilterTab === tab.id ? 'bg-muted/60 font-semibold' : ''"
                :aria-pressed="String(activeFilterTab === tab.id)"
                @click="activeFilterTab = tab.id; showFilterSheet = false"
              >
                <Check class="w-5 h-5 flex-shrink-0" :class="activeFilterTab === tab.id ? 'text-primary' : 'invisible'" />
                <span class="flex-1">{{ tab.label }}</span>
                <span class="font-mono text-xs text-muted-foreground">{{ tab.count }}</span>
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- One volume's actions on a phone, as a bottom sheet. -->
    <Teleport to="body">
      <Transition name="sheet" :duration="260">
        <div
          v-if="sheetVolume"
          class="sheet-backdrop fixed inset-0 z-[60] bg-black/50 flex items-end"
          @click.self="closeVolumeSheet"
          @keydown.esc="closeVolumeSheet"
        >
          <div
            ref="sheetEl"
            role="dialog"
            aria-modal="true"
            :aria-label="$t('title.volume.actions', { label: entryLabel(sheetVolume) })"
            tabindex="-1"
            class="sheet-panel w-full max-h-[85vh] overflow-y-auto rounded-t-2xl border-t border-border bg-card shadow-2xl px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] focus:outline-none"
          >
            <div class="mx-auto mb-2 h-1 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
            <div class="flex items-center gap-3 px-1 pb-3 border-b border-border/60">
              <img :src="volumeCoverUrl(sheetVolume)" alt="" class="w-10 h-14 rounded-md object-cover bg-muted flex-shrink-0" />
              <div class="min-w-0">
                <p class="text-sm font-semibold text-foreground truncate">{{ sheetVolume.title }}</p>
                <p class="text-xs text-muted-foreground">
                  {{ entryLabel(sheetVolume) }} ·
                  <span v-if="sheetVolume.is_finished" class="text-emerald-500 font-medium">{{ vocab.done }}</span>
                  <span v-else-if="isSkipped(sheetVolume)" class="text-sky-500 font-medium">{{ $t('title.status.skipped') }}</span>
                  <span v-else-if="hasStarted(sheetVolume)" class="text-primary font-medium">{{ positionLabel(sheetVolume, true) }}</span>
                  <span v-else>{{ $t('title.status.notStarted') }}</span>
                </p>
              </div>
            </div>

            <div class="flex flex-col py-1.5">
              <button type="button" class="sheet-item" @click="sheetRun(openVolumeReader)">
                <Play v-if="hasStarted(sheetVolume) && !sheetVolume.is_finished" class="w-5 h-5 text-primary fill-current" />
                <BookOpen v-else class="w-5 h-5 text-primary" />
                <span class="font-semibold">{{ sheetVolume.is_finished ? typed('againLower') : (hasStarted(sheetVolume) ? $t('common.resume') : vocab.verb) }}</span>
              </button>
              <button type="button" class="sheet-item" @click="sheetRun(toggleVolumeReadStatus)">
                <BookCheck v-if="!sheetVolume.is_finished" class="w-5 h-5 text-emerald-500" />
                <RotateCcw v-else class="w-5 h-5 text-muted-foreground" />
                <span>{{ sheetVolume.is_finished ? $t('title.volume.markNotStarted') : typed('markAs') }}</span>
              </button>
              <button v-if="!sheetVolume.is_finished" type="button" class="sheet-item" @click="sheetRun(toggleVolumeSkipped)">
                <FastForward class="w-5 h-5 text-sky-500" />
                <span>{{ isSkipped(sheetVolume) ? $t('title.skip.unskip') : typed('skipThis') }}</span>
              </button>
              <button type="button" class="sheet-item" @click="sheetRun(openBookmarks)">
                <Bookmark class="w-5 h-5 text-muted-foreground" />
                <span>{{ $t('title.bookmarks.label') }}</span>
              </button>
              <button v-if="downloads.canDownload(sheetVolume)" type="button" class="sheet-item" @click="sheetRun(toggleVolumeDownload)">
                <CheckCircle2 v-if="downloads.isDownloaded(sheetVolume.id)" class="w-5 h-5 text-emerald-500" />
                <Loader2 v-else-if="downloads.isDownloading(sheetVolume.id)" class="w-5 h-5 animate-spin text-muted-foreground" />
                <Download v-else class="w-5 h-5 text-muted-foreground" />
                <span>{{ downloadLabel(sheetVolume) }}</span>
              </button>
              <button v-if="customizationStore.ratings.showPersonal" type="button" class="sheet-item" @click="sheetRun(openRating)">
                <Star class="w-5 h-5" :class="sheetVolume.user_rating ? 'text-amber-400 fill-amber-400' : 'text-muted-foreground'" />
                <span>{{ sheetVolume.user_rating ? $t('title.rating.yourRatingChange', { rating: $n(sheetVolume.user_rating) }) : typed('rateThis') }}</span>
              </button>
            </div>

            <button type="button" @click="closeVolumeSheet" class="w-full h-11 rounded-xl bg-muted text-sm font-medium text-foreground active:scale-[0.98] transition">
              {{ $t('common.cancel') }}
            </button>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Skip volumes dialog -->
    <!-- "Mark the earlier ones too?" -->
    <Transition
      enter-from-class="opacity-0 translate-y-2" leave-to-class="opacity-0"
      enter-active-class="transition duration-200" leave-active-class="transition duration-150"
    >
      <div
        v-if="markEarlier"
        role="status"
        class="fixed left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md bg-card border border-border rounded-xl shadow-2xl px-4 py-3 flex items-center gap-3"
        style="bottom: calc(1rem + env(safe-area-inset-bottom, 0px))"
      >
        <p class="flex-1 text-xs text-foreground">
          {{ typed('markEarlier', { count: markEarlier.ids.length }) }}
        </p>
        <button type="button" @click="confirmMarkEarlier" class="h-8 px-3 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition shrink-0">
          {{ $t('title.markEarlier.markAll') }}
        </button>
        <button type="button" @click="markEarlier = null" class="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted shrink-0" :aria-label="$t('title.markEarlier.noThanks')">
          <X class="w-4 h-4" />
        </button>
      </div>
    </Transition>

    <div
      v-if="showSkipDialog && series"
      class="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      @click.self="showSkipDialog = false"
    >
      <div class="bg-card border border-border rounded-2xl w-full max-w-sm shadow-2xl p-5 flex flex-col gap-4" role="dialog" aria-labelledby="skip-dialog-title">
        <div>
          <h3 id="skip-dialog-title" class="text-sm font-semibold text-foreground flex items-center gap-2">
            <FastForward class="w-4 h-4 text-sky-500" />
            {{ typed('skipUnits') }}
          </h3>
          <p class="text-xs text-muted-foreground mt-1">
            {{ typed('skipBody', { hint: skipHint }) }}
          </p>
        </div>

        <label class="flex flex-col gap-1.5">
          <span class="text-xs font-medium text-foreground">{{ $t('title.skip.through') }}</span>
          <select
            v-model="skipThroughId"
            class="field h-10 text-sm"
          >
            <option v-for="v in orderedVolumes" :key="v.id" :value="v.id">{{ volumeLabel(v) }}{{ v.title && v.volume != null ? ` — ${v.title}` : '' }}</option>
          </select>
        </label>

        <p class="text-xs" :class="volumesToSkip.length ? 'text-foreground' : 'text-muted-foreground'">
          <I18nT v-if="volumesToSkip.length" :keypath="`title.typed.skips.${typeKey}`" :params="{ count: volumesToSkip.length, range: skipRange }" tag="">
            <template #n><strong>{{ volumesToSkip.length }}</strong></template>
          </I18nT>
          <template v-else>{{ typed('nothingToSkip') }}</template>
        </p>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            v-if="series.skippedCount"
            type="button"
            @click="clearAllSkips"
            class="h-9 px-3 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition"
          >
            {{ $t('title.skip.unskipAll', { count: series.skippedCount }) }}
          </button>
          <span v-else />
          <div class="flex items-center gap-2">
            <button type="button" @click="showSkipDialog = false" class="h-9 px-3 rounded-lg bg-secondary text-secondary-foreground text-xs font-medium hover:bg-secondary/80 transition">
              {{ $t('common.cancel') }}
            </button>
            <button
              type="button"
              @click="confirmSkipThrough"
              :disabled="!volumesToSkip.length"
              class="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition disabled:opacity-50"
            >
              {{ volumesToSkip.length ? $t('title.skip.confirm', { count: volumesToSkip.length }) : $t('title.skip.skip') }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- EPUB reader and video player: every title opens here first, then plays from here -->
    <EpubReader
      v-if="activeEpubItem"
      :item="activeEpubItem"
      @close="activeEpubItem = null; fetchSeriesData()"
    />
    <!-- Opening sequence. The player loads underneath, held, so the title starts as the clip ends. -->
    <IntroSequence v-if="introFor" @done="introFor = null" />
    <VideoPlayer
      v-if="activeVideoItem"
      :key="activeVideoItem.id"
      :item="activeVideoItem"
      :held="!!introFor"
      @close="activeVideoItem = null; fetchSeriesData()"
      @play-next="activeVideoItem = $event"
    />

    <MangaReader
      v-if="activeReadingItem"
      :item="activeReadingItem"
      :volumes="readerVolumes"
      @switch-volume="handleSwitchVolume"
      @close="handleReaderClose"
    />

    <BookmarksModal
      :isOpen="showBookmarksModal"
      :item="selectedBookmarksItem"
      @close="showBookmarksModal = false"
      @select-manga-page="handleMangaJump"
    />


    <!-- Metadata search (series-wide or single volume) -->
    <MetadataSearchModal
      :isOpen="showMetadataModal"
      :item="metadataTargetItem"
      :applyToIds="metadataApplyIds"
      @close="showMetadataModal = false"
      @applied="handleMetadataApplied"
    />

    <ChapterEditor v-if="chapterEditorItem" :item="chapterEditorItem" @close="chapterEditorItem = null" />
    <EditionLinkModal v-if="editionLinkItem" :item="editionLinkItem" @close="editionLinkItem = null" @changed="loadCompanion" />
  </div>
</template>

<script setup>
import { placeholderCover } from '../utils/placeholder';
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick, defineAsyncComponent } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import api from '../api/client';
import { useThemeStore } from '../stores/theme';
import { useDialogStore } from '../stores/dialog';
import { useAuthStore } from '../stores/auth';
import { useCustomizationStore } from '../stores/customization';
import Navbar from '../components/Navbar.vue';
import Sidebar from '../components/Sidebar.vue';
const MangaReader = defineAsyncComponent(() => import('../components/MangaReader.vue'));
const EpubReader = defineAsyncComponent(() => import('../components/EpubReader.vue'));
const VideoPlayer = defineAsyncComponent(() => import('../components/VideoPlayer.vue'));
// Loaded up front, not lazily: it has to start playing while the Play press still counts
// as a user gesture, or browsers mute it.
import IntroSequence from '../components/IntroSequence.vue';
import { usePlayerStore } from '../stores/player';
import { vocabFor, entryLabel, isTimeBased, isVideo, isListen, realCreator } from '../utils/mediaVocab';
import { downloadKind } from '../stores/downloads';
const BookmarksModal = defineAsyncComponent(() => import('../components/BookmarksModal.vue'));
const MetadataSearchModal = defineAsyncComponent(() => import('../components/MetadataSearchModal.vue'));
import RatingBar from '../components/RatingBar.vue';
import MissingFilmAction from '../components/MissingFilmAction.vue';
import AvailabilityBadge from '../components/AvailabilityBadge.vue';
import AddToListButton from '../components/AddToListButton.vue';
import ChapterEditor from '../components/features/ChapterEditor.vue';
import EditionLinkModal from '../components/features/EditionLinkModal.vue';
import { startParty } from '../utils/party';
import { coverUrl as buildCoverUrl, stillUrl, bookFileUrl, readsAsEpub } from '../utils/cover';
import { t, te, n, d, relative, languageName } from '../i18n';
import I18nT from '../i18n/I18nT.vue';
import { formatClock } from '../utils/time';
import {
  ArrowLeft,
  ChevronRight,
  Sun,
  Moon,
  User,
  Palette,
  Home,
  Layers,
  Book,
  BookOpen,
  BookCheck,
  Folder,
  Play,
  Check,
  RotateCcw,
  ArrowUpDown,
  LayoutGrid,
  ListFilter,
  ChevronDown,
  List,
  BookX,
  Bookmark,
  Star,
  AlertCircle,
  Loader2,
  Search,
  Download,
  CheckCircle2,
  FastForward,
  Clock,
  Clapperboard,
  Users,
  Info,
  PartyPopper,
  Baby,
  Archive,
  Undo2,
  X,
  MoreHorizontal,
  EyeOff,
  ListPlus,
  ListStart,
  Link2,
  Headphones,
  BookOpenText,
  ListTree
} from '@lucide/vue';
import { useHiding } from '../composables/useHiding';
import { useDownloadsStore } from '../stores/downloads';

const route = useRoute();
const router = useRouter();
const themeStore = useThemeStore();
const dialog = useDialogStore();
const authStore = useAuthStore();
const customizationStore = useCustomizationStore();

const isSidebarLayout = computed(() => customizationStore.effectiveLayoutMode(authStore.user) === 'sidebar');

function handleNavFilter(type) {
  router.push({ path: '/', query: { type } });
}
function handleNavSearch(query) {
  if (query) {
    router.push({ path: '/', query: { search: query } });
  } else {
    router.push({ path: '/' });
  }
}

const loading = ref(true);
const actionLoading = ref(false);
const player = usePlayerStore();
// A title's extras, and (for a title in a collection) the collection it belongs to.
const overviewExpanded = ref(false);
const credits = ref(null);
const extrasList = ref([]);
const collection = ref(null);
// The film's TMDB collection, including films this server lacks unless the admin hides them.
const filmCollection = ref(null);
// In release order, like the collection's own page.
const collectionSiblings = computed(() =>
  (collection.value?.volumes || [])
    .filter((v) => v.id !== series.value?.id)
    .sort((a, b) => (a.release_date || '9999').localeCompare(b.release_date || '9999'))
);
const activeEpubItem = ref(null);
const activeVideoItem = ref(null);
// A title waiting for the opening sequence to finish (IntroSequence) before it plays.
const introFor = ref(null);
const error = ref(null);
const series = ref(null);

const activeFilterTab = ref('all'); // 'all', 'unread', 'in_progress', 'completed'
const sortAscending = ref(true);
const viewLayout = ref('grid'); // 'grid' or 'list'

const activeReadingItem = ref(null);
const showBookmarksModal = ref(false);
const selectedBookmarksItem = ref(null);

// Metadata modal, for series-wide and per-volume edits
const showMetadataModal = ref(false);
const metadataTargetItem = ref(null);
const metadataApplyIds = ref([]);

function openSeriesMetadataSearch() {
  if (!series.value) return;
  // One title: edit the title itself. The series-wide editor would save its name as a series.
  if (isSingle.value) {
    metadataTargetItem.value = series.value.volumes[0];
    metadataApplyIds.value = [];
    showMetadataModal.value = true;
    return;
  }
  const firstVol = series.value.volumes?.[0];
  metadataTargetItem.value = {
    id: firstVol?.id,
    library_id: firstVol?.library_id,
    cover_path: firstVol?.cover_path,
    media_type: mediaType.value,
    title: series.value.name,
    series: series.value.name,
    author: series.value.author && series.value.author !== 'Unknown Author' ? series.value.author : null,
    artists: series.value.artists,
    description: series.value.description,
    genres: series.value.genres,
    themes: series.value.themes,
    publisher: series.value.publisher,
    status: series.value.status,
    release_date: series.value.release_date
  };
  metadataApplyIds.value = series.value.volumes.map((v) => v.id);
  showMetadataModal.value = true;
}

async function handleMetadataApplied() {
  showMetadataModal.value = false;
  // A one-title series page whose title just moved to another series (or none): follow it,
  // rather than reload a series that's now empty.
  const seriesParam = route.params.seriesName;
  const edited = metadataApplyIds.value.length ? null : metadataTargetItem.value;
  if (seriesParam && edited?.id) {
    try {
      const fresh = (await api.get(`/items/${edited.id}`)).data.item;
      if (fresh && fresh.series !== seriesParam) {
        router.replace(fresh.series ? { path: `/series/${encodeURIComponent(fresh.series)}`, query: route.query } : `/title/${fresh.id}`);
        return;
      }
    } catch (e) { /* reload below */ }
  }
  await fetchSeriesData();
}

function splitTags(str) {
  return str ? str.split(',').map((s) => s.trim()).filter(Boolean) : [];
}
const genreTags = computed(() => splitTags(series.value?.genres));
const themeTags = computed(() => splitTags(series.value?.themes));

// ─── Cover URLs ─────────────────────────────────────────────────────────────
// TMDB banner art: w1280, or the original on big screens.
const tmdbImage = (size, path) => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);
const backdropUrl = computed(() => (isVideoType.value ? tmdbImage('w1280', credits.value?.backdropPath) : null));
const backdropSrcset = computed(() => {
  const path = credits.value?.backdropPath;
  return path ? `${tmdbImage('w1280', path)} 1280w, ${tmdbImage('original', path)} 2560w` : undefined;
});
const logoUrl = computed(() => (backdropUrl.value ? tmdbImage('w500', credits.value?.logoPath) : null));

const primaryCoverUrl = computed(() => {
  if (!series.value || !series.value.volumes || series.value.volumes.length === 0) {
    return placeholderCover(vocab.value.type, { width: 400, height: 600 });
  }
  // The cover of the current volume (in progress or next up), not always volume 1.
  let current = series.value.nextVolume || series.value.volumes[0];
  if (isVideo(current.media_type) && current.cover_source === 'frame') {
    current = series.value.volumes.find((v) => v.cover_path && v.cover_source !== 'frame') || current;
  }
  if (current.cover_path) {
    return buildCoverUrl(current, { width: 720 });
  }
  return placeholderCover(vocab.value.type, { width: 400, height: 600 });
});

function volumeCoverUrl(vol, width = 360) {
  if (vol.cover_path) {
    return buildCoverUrl(vol, { width });
  }
  return placeholderCover(vol.title?.charAt(0));
}

// ─── Filter Tabs & Counts ───────────────────────────────────────────────────
const filterTabs = computed(() => {
  if (!series.value || !series.value.volumes) return [];
  const vols = series.value.volumes;
  const completed = vols.filter(v => v.is_finished).length;
  const skipped = vols.filter(isSkipped).length;
  const inProgress = vols.filter(v => !v.is_finished && !isSkipped(v) && v.progress_percent > 0).length;
  const unread = vols.length - completed - skipped - inProgress;

  const tabs = [
    { id: 'all', label: typed('allUnits'), count: vols.length },
    { id: 'unread', label: t('title.filter.notStarted'), count: unread },
    { id: 'in_progress', label: t('title.filter.inProgress'), count: inProgress },
    { id: 'completed', label: t('title.filter.completed'), count: completed },
  ];
  if (skipped) tabs.push({ id: 'skipped', label: t('title.status.skipped'), count: skipped });
  return tabs;
});

// ─── Sorted and Filtered Volumes ────────────────────────────────────────────
const filteredVolumes = computed(() => {
  if (!series.value || !series.value.volumes) return [];

  let list = [...series.value.volumes];

  if (activeFilterTab.value === 'unread') {
    list = list.filter(v => !v.is_finished && !isSkipped(v) && (!v.progress_percent || v.progress_percent === 0));
  } else if (activeFilterTab.value === 'in_progress') {
    list = list.filter(v => !v.is_finished && !isSkipped(v) && v.progress_percent > 0);
  } else if (activeFilterTab.value === 'completed') {
    list = list.filter(v => v.is_finished);
  } else if (activeFilterTab.value === 'skipped') {
    list = list.filter(isSkipped);
  }

  list.sort((a, b) => {
    let diff = 0;
    if (a.volume == null && b.volume == null) {
      diff = a.title.localeCompare(b.title, undefined, { numeric: true });
    } else if (a.volume == null) {
      diff = 1;
    } else if (b.volume == null) {
      diff = -1;
    } else {
      diff = a.volume - b.volume;
    }
    return sortAscending.value ? diff : -diff;
  });

  return list;
});

// ─── Main button ────────────────────────────────────────────────────────────
const smartCtaState = computed(() => {
  if (!series.value || !series.value.nextVolume) {
    return { label: typed('start'), subLabel: '', isResume: false, isFinished: false };
  }
  const next = series.value.nextVolume;
  // A single title needs no "Vol 1" — the page is already about it.
  const which = series.value.volumeCount > 1 ? entryLabel(next) : '';

  if (!next.is_finished && hasStarted(next)) {
    return {
      label: typed('continue'),
      subLabel: [which, positionLabel(next, true)].filter(Boolean).join(' · '),
      isResume: true,
      isFinished: false
    };
  } else if (coveredCount.value === series.value.volumeCount && series.value.volumeCount > 0) {
    return { label: typed('again'), subLabel: which, isResume: false, isFinished: true };
  }
  return { label: typed('start'), subLabel: which, isResume: false, isFinished: false };
});

// ─── Offline downloads ──────────────────────────────────────────────────────────
const downloads = useDownloadsStore();

function downloadLabel(vol) {
  if (downloads.isDownloaded(vol.id)) return t('title.download.downloaded');
  if (downloads.isDownloading(vol.id)) return t('title.download.downloading');
  return t('title.download.forOffline');
}

function toggleVolumeDownload(vol) {
  if (downloads.isDownloaded(vol.id)) downloads.remove(vol.id);
  else if (downloads.isDownloading(vol.id)) downloads.cancel(vol.id);
  else downloads.download(vol);
}

const undownloadedUnread = computed(() => (series.value?.volumes || []).filter(
  (v) => !v.is_finished && !isSkipped(v) && downloads.canDownload(v) && !downloads.isDownloaded(v.id) && !downloads.isDownloading(v.id)
));

// ─── Hero actions ────────────────────────────────────────────────────────────
// Everything beside the main button: a row on wide screens, a labelled menu on phones.
const showActionMenu = ref(false);

const heroActions = computed(() => {
  const s = series.value;
  if (!s) return [];
  const actions = [];

  if (canStartParty.value) {
    actions.push({
      key: 'party', label: t('title.actions.watchTogether'), title: t('title.actions.watchTogetherTitle'),
      icon: startingParty.value ? Loader2 : PartyPopper, spin: startingParty.value, iconClass: 'text-primary',
      disabled: startingParty.value, run: startWatchParty, onPhone: true
    });
  }
  actions.push({
    key: 'done', label: s.volumeCount > 1 ? typed('markAllDone') : typed('markDone'), title: typed('markEverything'),
    icon: Check, iconClass: 'text-emerald-500',
    disabled: s.readCount === s.volumeCount || actionLoading.value, run: markAllAsRead
  });
  actions.push({
    key: 'reset', label: t('title.actions.resetHistory'), title: t('title.actions.resetHistoryTitle'),
    icon: RotateCcw, iconClass: 'text-muted-foreground',
    disabled: (s.readCount === 0 && s.inProgressCount === 0) || actionLoading.value, run: markAllAsUnread
  });
  if (s.volumeCount > 1) {
    actions.push({
      key: 'skip', label: typed('skipUnitsMenu'), title: typed('skipCovered'),
      icon: FastForward, iconClass: 'text-sky-500', disabled: actionLoading.value, run: openSkipDialog
    });
  }
  if (isSingle.value && downloads.canDownload(single.value)) {
    const it = single.value;
    const done = downloads.isDownloaded(it.id);
    const busy = downloads.isDownloading(it.id);
    actions.push({
      key: 'download', label: done ? t('title.download.doneShort') : (busy ? t('title.download.busyShort') : t('common.download')), title: downloadLabel(it),
      icon: done ? CheckCircle2 : (busy ? Loader2 : Download), spin: busy,
      iconClass: done ? 'text-emerald-500' : 'text-muted-foreground', run: () => toggleVolumeDownload(it)
    });
  }
  // Over plain http:// downloads are impossible; explain rather than hide the button.
  if (offerHttpsForDownloads.value) {
    actions.push({
      key: 'download-https', label: t('common.download'), title: t('title.download.forOffline'),
      icon: Download, iconClass: 'text-muted-foreground', run: explainDownloadsNeedHttps
    });
  }
  if (isSingle.value) {
    actions.push({
      key: 'bookmarks', label: t('title.bookmarks.short'), title: t('title.bookmarks.title'),
      icon: Bookmark, iconClass: 'text-muted-foreground', run: () => openBookmarks(single.value)
    });
  }
  if (!isSingle.value && downloads.supported && undownloadedUnread.value.length) {
    const count = undownloadedUnread.value.length;
    actions.push({
      key: 'download-rest', label: t('title.download.remaining', { count }), title: typed('downloadRemaining', { count }),
      icon: Download, iconClass: 'text-muted-foreground', run: downloadUnread
    });
  }
  // Up Next (listening queue), the other edition of the same book, and chapter fixes.
  const it = single.value;
  if (it && isListen(it.media_type)) {
    const queued = player.upNext.some((q) => q.id === it.id);
    actions.push(queued
      ? { key: 'queue', label: t('features.queue.queued'), title: t('features.queue.removeTitle'), icon: CheckCircle2, iconClass: 'text-emerald-500', run: () => player.removeFromQueue(it.id) }
      : { key: 'queue', label: t('features.queue.add'), title: t('features.queue.addTitle'), icon: ListPlus, iconClass: 'text-muted-foreground', run: () => queueTitle(it, false) });
    if (!queued && player.currentItem && player.currentItem.id !== it.id) {
      actions.push({ key: 'queue-next', label: t('features.queue.playNext'), title: t('features.queue.playNextTitle'), icon: ListStart, iconClass: 'text-muted-foreground', run: () => queueTitle(it, true) });
    }
  }
  if (it && companion.value?.companion) {
    const other = companion.value.companion;
    const toAudio = isListen(other.media_type);
    actions.push({
      key: 'companion', label: toAudio ? t('features.editions.listen') : t('features.editions.read'),
      title: t('features.editions.switchTitle', { percent: n(Math.round(companion.value.fromPercent || 0) / 100, { style: 'percent' }) }),
      icon: toAudio ? Headphones : BookOpenText, iconClass: 'text-primary', disabled: switching.value, run: switchEdition, onPhone: true
    });
  }
  if (it && authStore.isEditor && ['book', 'audiobook'].includes(it.media_type)) {
    actions.push({ key: 'edition', label: t('features.editions.link'), title: t('features.editions.linkTitle'), icon: Link2, iconClass: 'text-muted-foreground', run: () => { editionLinkItem.value = it; } });
  }
  if (it && authStore.isEditor && isListen(it.media_type)) {
    actions.push({ key: 'chapters', label: t('features.chapters.short'), title: t('features.chapters.title'), icon: ListTree, iconClass: 'text-muted-foreground', run: () => { chapterEditorItem.value = it; } });
  }
  if (authStore.isEditor) {
    actions.push({
      key: 'metadata', label: t('title.actions.editMetadata'),
      title: s.volumeCount > 1 ? typed('metadataAll') : t('title.actions.metadataOne'),
      icon: Search, iconClass: 'text-muted-foreground', run: openSeriesMetadataSearch
    });
  }
  // Videos some devices can't play: the server converts once, in the background.
  // A film shows its copy's status; a series queues its episodes.
  const copy = compat.value;
  if (copy?.eligible && (copy.canRequest || copy.status !== 'none')) {
    const state = copy.status;
    actions.push(state === 'done'
      ? { key: 'convert', label: t('title.actions.converted'), title: t('title.actions.convertedTitle'), icon: CheckCircle2, iconClass: 'text-emerald-500', disabled: true }
      : state === 'running'
        ? { key: 'convert', label: t('title.actions.converting', { percent: n(copy.progress, { style: 'percent' }) }), title: t('title.actions.convertTitle'), icon: Loader2, spin: true, iconClass: 'text-muted-foreground', disabled: true }
        : state === 'queued'
          ? { key: 'convert', label: t('title.actions.convertWaiting'), title: t('title.actions.convertTitle'), icon: Clock, iconClass: 'text-muted-foreground', disabled: true }
          : { key: 'convert', label: t('title.actions.convert'), title: state === 'failed' ? t('title.actions.convertRetryTitle') : t('title.actions.convertTitle'), icon: Clapperboard, iconClass: 'text-muted-foreground', disabled: converting.value || !copy.canRequest, run: convertSingle });
  } else if (authStore.isAdmin && !isSingle.value && isVideoType.value) {
    actions.push({
      key: 'convert-all', label: t('title.actions.convertAll'), title: t('title.actions.convertAllTitle'),
      icon: Clapperboard, iconClass: 'text-muted-foreground', disabled: converting.value, run: convertAll
    });
  }
  // Admins: keep a film or the season on screen as history before deleting its files.
  if (authStore.isAdmin) {
    const target = offloadTarget.value;
    if (target) {
      actions.push(target.offloaded
        ? { key: 'unoffload', label: t('title.actions.undoOffload'), title: t('title.actions.undoOffloadTitle', { target: target.label }), icon: Undo2, iconClass: 'text-muted-foreground', disabled: actionLoading.value, run: () => setOffloaded(target, false) }
        : { key: 'offload', label: t('title.actions.keepAsHistory'), title: t('title.actions.keepAsHistoryTitle', { target: target.label }), icon: Archive, iconClass: 'text-muted-foreground', disabled: actionLoading.value, run: () => setOffloaded(target, true) });
    }
  }
  if (authStore.isEditor && kidsStatus.value) {
    const k = kidsStatus.value;
    actions.push({
      key: 'kids', label: k.allowed ? t('title.actions.inKidsMode') : t('title.actions.kids'), title: kidsTitle.value,
      icon: Baby, iconClass: k.allowed ? 'text-sky-500' : 'text-muted-foreground',
      btnClass: ['disabled:opacity-70', k.allowed ? '!text-sky-500 !border-sky-500/40' : ''],
      pressed: String(k.allowed),
      disabled: k.via === 'library' || (k.via === 'series' && s.standalone) || kidsBusy.value, run: toggleKids
    });
  }
  // Hide the whole series, or everything by this author, for this account only.
  if (hideSeriesName.value) {
    actions.push({
      key: 'hide-series', label: vocab.value.hideSeries, title: t('title.actions.hideTitle'),
      icon: EyeOff, iconClass: 'text-muted-foreground', run: () => hideWhole('series')
    });
  }
  if (shownCreator.value && shownCreator.value.toLowerCase() !== String(hideSeriesName.value || '').toLowerCase()) {
    actions.push({
      key: 'hide-author', label: vocab.value.hideCreator, title: t('title.actions.hideTitle'),
      icon: EyeOff, iconClass: 'text-muted-foreground', run: () => hideWhole('author')
    });
  }
  return actions;
});
const phoneMenuActions = computed(() => heroActions.value.filter((a) => !a.onPhone));

// The series this page is (or that its title belongs to), for "Hide series".
const hideSeriesName = computed(() => {
  const s = series.value;
  if (!s) return null;
  if (isSingle.value) return single.value?.series || null;
  return s.standalone ? null : s.name;
});
const hiding = useHiding();
async function hideWhole(kind) {
  const done = kind === 'series'
    ? await hiding.hideSeries(hideSeriesName.value)
    : await hiding.hideAuthor(shownCreator.value);
  // The page's titles are now hidden from this account, so there's nothing left to show here.
  if (done) goBackToType();
}

// ─── Converted copy ──────────────────────────────────────────────────────────
// A video's converted-copy status (GET /media/video/:id/compat), polled while pending.
const compat = ref(null);
const converting = ref(false);
let compatTimer = null;

async function loadCompat() {
  clearTimeout(compatTimer);
  const item = single.value;
  if (!item || !isVideoType.value) {
    compat.value = null;
    return;
  }
  try {
    const { data } = await api.get(`/media/video/${item.id}/compat`);
    if (single.value?.id !== item.id) return; // the page moved on meanwhile
    compat.value = data;
    if (data.status === 'queued' || data.status === 'running') compatTimer = setTimeout(loadCompat, 4000);
  } catch {
    // The button is an extra: a file that can't be checked simply doesn't get one.
    compat.value = null;
  }
}

async function convertSingle() {
  converting.value = true;
  try {
    compat.value = (await api.post(`/media/video/${single.value.id}/compat`)).data;
    compatTimer = setTimeout(loadCompat, 4000);
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.convertFailed'));
  } finally {
    converting.value = false;
  }
}

// A series: the server looks through its videos and queues the ones that need a copy.
async function convertAll() {
  const itemIds = (series.value?.volumes || []).map((v) => v.id);
  if (!itemIds.length) return;
  converting.value = true;
  try {
    const { data } = await api.post('/settings/compat/queue', { itemIds });
    dialog.alert(t('title.actions.convertAllStarted', { count: n(data.total) }));
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.convertFailed'));
  } finally {
    converting.value = false;
  }
}

onUnmounted(() => clearTimeout(compatTimer));

// What the admin "Keep as History" action applies to: this film or book, the season on
// screen, or (a series without seasons) every volume.
const offloadTarget = computed(() => {
  if (!series.value) return null;
  let items; let label;
  if (isSingle.value) {
    items = [single.value];
    label = t('title.offload.targetTitle', { title: single.value.title });
  } else if (isEpisodic.value && activeSeason.value) {
    items = activeSeason.value.episodes;
    const name = series.value.name;
    const number = activeSeason.value.seasonNumber;
    label = number == null ? t('title.offload.targetOther', { name })
      : number === 0 ? t('title.offload.targetSpecials', { name })
        : t('title.offload.targetSeason', { name, number });
  } else {
    items = series.value.volumes || [];
    label = t('title.offload.targetAll', { name: series.value.name });
  }
  if (!items.length) return null;
  return { ids: items.map((i) => i.id), label, offloaded: items.every((i) => i.offloaded_at) };
});

async function setOffloaded(target, offload) {
  if (offload) {
    const ok = await dialog.confirm({
      title: t('title.offload.confirmTitle'),
      message: t('title.offload.confirmMessage', { target: `${target.label.charAt(0).toUpperCase()}${target.label.slice(1)}` }),
      confirmText: t('title.offload.confirmButton')
    });
    if (!ok) return;
  }
  actionLoading.value = true;
  try {
    await api.post(`/admin/health/${offload ? 'offload' : 'unoffload'}`, { itemIds: target.ids });
    await fetchSeriesData();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.changeFailed'));
  } finally {
    actionLoading.value = false;
  }
}

const offerHttpsForDownloads = computed(() => !downloads.supported && downloads.needsHttps &&
  (series.value?.volumes || []).some((v) => downloadKind(v)));

async function explainDownloadsNeedHttps() {
  const go = await dialog.confirm({
    title: t('title.download.httpsTitle'),
    message: t('title.download.httpsMessage'),
    confirmText: t('title.download.httpsConfirm'),
    cancelText: t('title.download.httpsCancel'),
    type: 'info'
  });
  if (go) router.push('/docs#pwa');
}

// One at a time, in reading order, so the next volume is usable as soon as possible.
async function downloadUnread() {
  for (const vol of [...undownloadedUnread.value]) {
    await downloads.download(vol);
  }
}

// ─── Single titles ──────────────────────────────────────────────────────────
// One title (or a series with only one) gets a title page instead of a list with tabs.

const isSingle = computed(() => (series.value?.volumes?.length || 0) === 1);
const shownCreator = computed(() => realCreator(series.value?.author, series.value?.name));
const single = computed(() => (isSingle.value ? series.value.volumes[0] : null));

const singleProgressLabel = computed(() => {
  const it = single.value;
  if (!it) return '';
  if (it.is_finished) return vocab.value.done;
  if (isSkipped(it)) return t('title.status.skipped');
  if (!hasStarted(it)) return t('title.status.notStarted');
  return t('title.position.withPercent', { position: positionLabel(it, true), percent: percent(it.progress_percent || 0) });
});

const singleFacts = computed(() => {
  const it = single.value;
  if (!it) return [];
  const facts = [];
  const year = it.release_date || null;
  if (year) facts.push({ label: t('title.facts.released'), value: year });
  if (isTimeBased(it.media_type) && it.duration) facts.push({ label: t('title.facts.length'), value: formatLength(it.duration) });
  if (it.total_pages) facts.push({ label: t('title.facts.pages'), value: n(it.total_pages) });
  if (shownCreator.value) facts.push({ label: vocab.value.creator, value: shownCreator.value });
  if (it.artists && it.artists !== it.author) facts.push({ label: isVideo(it.media_type) ? t('title.facts.cast') : it.media_type === 'audiobook' ? t('title.facts.narrators') : t('title.facts.artists'), value: it.artists });
  if (it.genres) facts.push({ label: t('title.facts.genres'), value: it.genres });
  if (it.publisher) facts.push({ label: t('title.facts.publisher'), value: it.publisher });
  if (it.language) facts.push({ label: t('title.facts.language'), value: languageName(it.language) });
  if (it.isbn) facts.push({ label: t('title.facts.isbn'), value: it.isbn });
  if (it.status) facts.push({ label: t('title.facts.status'), value: it.status });
  if (it.format) facts.push({ label: t('title.facts.format'), value: it.format.toUpperCase() });
  if (it.file_size) facts.push({ label: t('title.facts.fileSize'), value: formatFileSize(it.file_size) });
  if (series.value?.libraryName) facts.push({ label: t('title.facts.library'), value: series.value.libraryName });
  if (it.progress_updated_at) facts.push({ label: t('title.facts.lastOpened'), value: formatDate(it.progress_updated_at) });
  // Calibre's custom columns, as the library's metadata.opf has them.
  for (const field of customFields.value) facts.push({ label: field.name, value: field.value });
  return facts;
});

// ─── Media-type vocabulary & helpers ────────────────────────────────────────
// Wording and progress display follow the media type being viewed.
const mediaType = computed(() =>
  series.value?.mediaType || series.value?.volumes?.[0]?.media_type || route.query.type || 'manga'
);
const vocab = computed(() => vocabFor(mediaType.value));
// Whole sentences per media type (title.typed) so each language can phrase them properly.
const MEDIA_TYPES = ['manga', 'book', 'audiobook', 'show', 'anime', 'movie'];
// Podcasts share the audiobook phrasing (listen, mark listened).
const typeKey = computed(() => (mediaType.value === 'podcast' ? 'audiobook' : MEDIA_TYPES.includes(mediaType.value) ? mediaType.value : 'book'));
function typed(key, params) {
  return t(`title.typed.${key}.${typeKey.value}`, params);
}
const isTimeBasedType = computed(() => isTimeBased(mediaType.value));
const navType = computed(() => mediaType.value);
const totalDuration = computed(() =>
  isTimeBasedType.value ? (series.value?.volumes || []).reduce((sum, v) => sum + (v.duration || 0), 0) : 0
);
const skipHint = computed(() => (mediaType.value === 'manga' || mediaType.value === 'book'
  ? t('title.skip.hintStory')
  : t('title.skip.hintOther')));

function unitsLabel(count) {
  return typed('units', { count });
}

// 42 → "42%" / "42 %", as the reader's language writes it.
function percent(value) {
  return n((value || 0) / 100, { style: 'percent' });
}

// Extras are typed by the scanner in English ("Trailer", "Behind the Scenes"); show the
// translation of the ones it knows.
function extraTypeLabel(type) {
  const key = `title.extraTypes.${String(type || '').toLowerCase().replace(/\s+/g, '')}`;
  return type && te(key) ? t(key) : type;
}

function hasStarted(vol) {
  return isTimeBased(vol.media_type) ? (vol.current_time || 0) > 1 : (vol.current_page || 0) > 0;
}

function formatLength(seconds) {
  const mins = Math.round((seconds || 0) / 60);
  if (mins < 60) return t('title.duration.minutes', { m: mins });
  return t('title.duration.hoursMinutes', { h: Math.floor(mins / 60), m: mins % 60 });
}

// Where you are in it: "p. 42" / "Page 42 of 180" for pages, "12:05" / "12:05 of 45:00" for time.
function positionLabel(vol, long = false) {
  if (isTimeBased(vol.media_type)) {
    const at = formatClock(vol.current_time);
    return long && vol.duration ? t('title.position.timeOf', { at, total: formatClock(vol.duration) }) : at;
  }
  if (!long) return t('title.position.pageShort', { page: vol.current_page });
  return vol.total_pages
    ? t('title.position.pageOf', { page: vol.current_page, total: vol.total_pages })
    : t('title.position.page', { page: vol.current_page });
}

// How long it is: pages for books/comics, running time for audio/video, else the format.
function lengthLabel(vol) {
  if (isTimeBased(vol.media_type) && vol.duration) return formatLength(vol.duration);
  if (vol.total_pages) return pagesLabel(vol.total_pages);
  return vol.format || '';
}

function pagesLabel(count) {
  return t('title.meta.pages', { count, pages: n(count) });
}

// Same-named series can exist in several libraries / media types; bulk actions stay on
// the one being viewed.
function seriesScopeParams() {
  return { library: series.value?.libraryId || undefined, type: series.value?.mediaType || undefined };
}

// ─── Title page: facts, seasons, cast & crew ───────────────────────────────
// Declared after the media-type helpers above: the season watcher reads them at setup.
const isVideoType = computed(() => isVideo(mediaType.value));
// A movie collection (Shrek, Star Wars…) lists its films like a show lists episodes.
const isMovieCollection = computed(() => mediaType.value === 'movie' && !isSingle.value);
// Episodes whose still couldn't be grabbed (unreadable file): show the cover instead.
const stillFailed = reactive({});

function yearOf(item) {
  return item?.release_date ? String(item.release_date).slice(0, 4) : null;
}

// Release order — films in a collection rarely carry a number, and alphabetical puts
// "Shrek the Third" after "Shrek Forever After".
const collectionFilms = computed(() => {
  if (!isMovieCollection.value) return [];
  const list = [...(series.value?.volumes || [])].sort((a, b) =>
    (a.release_date || '9999').localeCompare(b.release_date || '9999') ||
    (a.volume ?? Infinity) - (b.volume ?? Infinity) ||
    a.title.localeCompare(b.title, undefined, { numeric: true })
  );
  return sortAscending.value ? list : list.reverse();
});

// The collection page's rows: the library's films plus the ones it doesn't have, in release
// order. Missing films only join when this is that TMDB collection (not one named by hand).
const collectionMissing = computed(() => {
  const fc = filmCollection.value;
  if (!isMovieCollection.value || !fc || fc.name !== series.value?.name) return [];
  return fc.parts.filter((p) => !p.itemId);
});
const collectionMissingCount = computed(() => collectionMissing.value.length);
const collectionRows = computed(() => {
  const rows = [
    ...collectionFilms.value.map((film) => ({ kind: 'film', film, part: null, key: film.id, date: film.release_date })),
    ...collectionMissing.value.map((part) => ({ kind: 'missing', film: null, part, key: `tmdb-${part.tmdbId}`, date: part.releaseDate }))
  ];
  rows.sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  return sortAscending.value ? rows : rows.reverse();
});

// A film page's "More in …" row: the rest of its TMDB collection, owned or not, in release
// order — or, without TMDB data, the other films the library files under the same series.
const moreInName = computed(() => filmCollection.value?.name || collection.value?.name || '');
// A film from a TMDB collection, as a list entry (so it can go on a watchlist unowned).
function partListPayload(part) {
  return {
    mediaType: 'movie',
    source: 'tmdb',
    externalId: String(part.tmdbId),
    title: part.title,
    releaseDate: part.releaseDate || null,
    overview: part.overview || null,
    coverUrl: part.posterUrl || null
  };
}

const moreInEntries = computed(() => {
  if (!isSingle.value || single.value?.media_type !== 'movie') return [];
  const selfId = single.value.id;
  const ownedEntry = (it) => ({
    key: it.id,
    title: it.title,
    year: yearOf(it),
    to: `/title/${it.id}`,
    cover: volumeCoverUrl(it),
    finished: !!it.is_finished,
    offloaded: it.offloaded_at || null
  });
  const fc = filmCollection.value;
  if (fc?.parts?.length) {
    const known = new Map((collection.value?.volumes || []).map((v) => [v.id, v]));
    return fc.parts
      .filter((p) => p.itemId !== selfId)
      .map((p) => (p.itemId
        ? { ...ownedEntry(known.get(p.itemId) || { id: p.itemId, title: p.title, release_date: p.releaseDate, cover_path: 'tmdb', offloaded_at: p.offloaded || null }), key: p.itemId }
        : { key: `tmdb-${p.tmdbId}`, title: p.title, year: p.releaseDate?.slice(0, 4) || null, part: p }));
  }
  return collectionSiblings.value.map(ownedEntry);
});
// A show's page lists its episodes by season; a lone episode opened on its own doesn't.
const isEpisodic = computed(() => (mediaType.value === 'show' || mediaType.value === 'anime') && !series.value?.standalone && (series.value?.volumes?.length || 0) > 0);

const ageRating = computed(() => single.value?.age_rating || series.value?.age_rating || series.value?.volumes?.[0]?.age_rating || null);
const shownStatus = computed(() => credits.value?.status || series.value?.status || single.value?.status || null);

const metaLine = computed(() => {
  const parts = [];
  const it = single.value || series.value?.volumes?.[0] || series.value;
  const year = series.value?.release_date ? String(series.value.release_date).slice(0, 4) : (it?.release_date ? String(it.release_date).slice(0, 4) : null);
  if (isMovieCollection.value) {
    // "2001–2010" for a collection, not just its first film's year.
    const years = (series.value?.volumes || []).map(yearOf).filter(Boolean).sort();
    if (years.length) parts.push(years[0] === years[years.length - 1] ? years[0] : `${years[0]}–${years[years.length - 1]}`);
  } else if (year) parts.push(year);
  if (isTimeBasedType.value) {
    if (isSingle.value && it?.duration) {
      parts.push(formatLength(it.duration));
    } else if (totalDuration.value > 0) {
      parts.push(formatLength(totalDuration.value));
    }
  } else if (series.value?.totalPages) {
    parts.push(pagesLabel(series.value.totalPages));
  }
  if (isEpisodic.value) {
    if (seasons.value.length > 1) {
      parts.push(t('title.meta.seasons', { count: seasons.value.length }));
    }
    const count = series.value?.volumeCount || series.value?.volumes?.length || 0;
    if (count > 0) {
      parts.push(t('title.meta.episodes', { count }));
    }
  } else if (!isSingle.value && series.value?.volumeCount) {
    parts.push(unitsLabel(series.value.volumeCount));
  }
  const ar = ageRating.value;
  if (ar) parts.push(ar);
  return parts;
});

const infoRows = computed(() => {
  const rows = [];
  const c = credits.value;
  const s = series.value;
  const it = single.value || s?.volumes?.[0];

  const genres = s?.genres || it?.genres;
  if (genres) rows.push({ label: t('title.facts.genres'), value: genres });

  if (isMovieCollection.value) {
    // Each film's own page carries its director, writers, studios and cast.
  } else if (isVideoType.value) {
    if (isEpisodic.value) {
      const creators = c?.creators?.length ? c.creators.join(', ') : shownCreator.value;
      if (creators) rows.push({ label: t('title.facts.createdBy'), value: creators });
    } else {
      const directors = c?.crew?.filter(cr => cr.job === 'Director').map(cr => cr.name) || [];
      const dirStr = directors.length ? directors.join(', ') : shownCreator.value;
      if (dirStr) rows.push({ label: t('title.facts.director'), value: dirStr });
    }
    const writers = c?.crew?.filter(cr => ['Screenplay', 'Writer', 'Story', 'Novel'].includes(cr.job)).map(cr => cr.name) || [];
    if (writers.length) rows.push({ label: t('title.facts.writers'), value: Array.from(new Set(writers)).join(', ') });
    const studios = c?.studios?.length ? c.studios.join(', ') : (s?.publisher || it?.publisher);
    if (studios) rows.push({ label: t('title.facts.studios'), value: studios });
    if (c?.networks?.length) rows.push({ label: t('title.facts.network'), value: c.networks.join(', ') });
  } else {
    if (shownCreator.value) rows.push({ label: vocab.value.creator, value: shownCreator.value });
    if (s?.artists && s.artists !== s.author) rows.push({ label: (it?.media_type || s.media_type) === 'audiobook' ? t('title.facts.narrators') : t('title.facts.artists'), value: s.artists });
    const publisher = s?.publisher || it?.publisher;
    if (publisher) rows.push({ label: t('title.facts.publisher'), value: publisher });
  }

  return rows;
});

// Episodes store season + episode/1000 in `volume` (see the scanner), so S02E05 is 2.005.
// Season 0 is specials. An episode with no number goes under "Other".
function getSeasonEpisode(item) {
  if (item?.volume == null) return { season: null, episode: null };
  const v = Number(item.volume);
  const season = Math.floor(v);
  const episode = Math.round((v - season) * 1000);
  return { season, episode: episode > 0 ? episode : null };
}

function seasonKey(season) {
  return season == null ? 'other' : `s${season}`;
}

const seasons = computed(() => {
  if (!isEpisodic.value || !series.value?.volumes) return [];
  const map = new Map();
  for (const ep of series.value.volumes) {
    const { season } = getSeasonEpisode(ep);
    if (!map.has(season)) map.set(season, []);
    map.get(season).push(ep);
  }
  // Numbered seasons in order, then specials (season 0), then anything unnumbered.
  const rank = (n) => (n == null ? Infinity : n === 0 ? Number.MAX_SAFE_INTEGER : n);
  const keys = [...map.keys()].sort((a, b) => rank(a) - rank(b));
  return keys.map((n) => {
    const eps = map.get(n);
    return {
      key: seasonKey(n),
      seasonNumber: n,
      label: n == null ? t('title.season.other') : n === 0 ? t('title.season.specials') : t('title.season.label', { number: n }),
      episodes: eps,
      watched: eps.filter((e) => e.is_finished).length,
      offloaded: eps.filter((e) => e.offloaded_at).length
    };
  });
});

const activeSeasonKey = ref(null);

// A season's poster: TMDB's for that season, or the show's own when TMDB has none (or it
// fails to load — offline, say).
const seasonPosterFailed = ref({});
function seasonPoster(season) {
  const tmdb = (credits.value?.seasons || []).find((x) => x.number === season.seasonNumber)?.posterUrl;
  return tmdb && !seasonPosterFailed.value[season.key] ? tmdb : primaryCoverUrl.value;
}
const activeSeason = computed(() => seasons.value.find(s => s.key === activeSeasonKey.value) || seasons.value[0] || null);

// Opening a show lands on the season you're up to. Later refreshes (marking an episode
// watched…) keep whichever season you've picked.
watch(seasons, (list) => {
  if (!list.length) return;
  if (activeSeasonKey.value && list.some((x) => x.key === activeSeasonKey.value)) return;
  const next = series.value?.nextVolume;
  const target = next && list.find((x) => x.key === seasonKey(getSeasonEpisode(next).season));
  activeSeasonKey.value = (target || list[0]).key;
});
watch(() => [route.params.seriesName, route.params.id], () => { activeSeasonKey.value = null; seasonPosterFailed.value = {}; });

const seasonEpisodes = computed(() => {
  if (!activeSeason.value) return [];
  const list = [...activeSeason.value.episodes];
  list.sort((a, b) => {
    const diff = (a.volume ?? Infinity) - (b.volume ?? Infinity) || a.title.localeCompare(b.title, undefined, { numeric: true });
    return sortAscending.value ? diff : -diff;
  });
  return list;
});

function episodeNumber(ep) {
  return getSeasonEpisode(ep).episode;
}

// A series-wide metadata edit copies the show's overview onto every episode; repeating it
// under each one says nothing, so only an episode's own synopsis is shown.
function episodeOverview(ep) {
  return ep.description && ep.description !== series.value?.description ? ep.description : '';
}

async function toggleSeasonWatched(season) {
  if (!season || !season.episodes.length) return;
  actionLoading.value = true;
  const markAsDone = season.watched < season.episodes.length;
  try {
    await Promise.all(season.episodes.map(ep =>
      api.post(`/progress/${ep.id}`, {
        isFinished: markAsDone ? 1 : 0,
        progressPercent: markAsDone ? 100 : 0,
        currentPage: markAsDone ? (ep.total_pages || 1) : 0,
        currentTime: markAsDone ? (ep.duration || 1) : 0,
        totalPages: ep.total_pages || 1,
        mark: true
      })
    ));
    await fetchSeriesData();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.seasonFailed'));
  } finally {
    actionLoading.value = false;
  }
}

// Director and writers, then cast in billing order, then crew; one card per person.
// Without TMDB credits, falls back to the names in the metadata.
const LEAD_JOBS = ['Director', 'Screenplay', 'Writer', 'Story', 'Novel', 'Characters'];
const people = computed(() => {
  if (!isVideoType.value || isMovieCollection.value) return [];
  const c = credits.value;
  const crewByName = new Map();
  for (const m of c?.crew || []) {
    const entry = crewByName.get(m.name) || { name: m.name, photo: m.photo, jobs: [] };
    if (!entry.jobs.includes(m.job)) entry.jobs.push(m.job);
    crewByName.set(m.name, entry);
  }
  const crew = [...crewByName.values()].map((m) => ({
    key: `crew-${m.name}`,
    name: m.name,
    role: m.jobs.join(', '),
    photo: m.photo,
    lead: m.jobs.some((j) => LEAD_JOBS.includes(j))
  }));

  let cast;
  if (c?.cast?.length) {
    cast = c.cast.map((m) => ({ key: `cast-${m.name}`, name: m.name, role: m.character, photo: m.photo }));
  } else {
    cast = splitTags(series.value?.artists).map((name) => ({ key: `cast-${name}`, name, role: null, photo: null }));
  }

  const lead = crew.filter((m) => m.lead);
  if (!lead.length && !c?.crew?.length && shownCreator.value) {
    lead.push({ key: `crew-${shownCreator.value}`, name: shownCreator.value, role: isEpisodic.value ? vocab.value.creator : t('title.facts.director'), photo: null });
  }
  return [...lead, ...cast, ...crew.filter((m) => !m.lead)];
});

function initials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const mediaFacts = computed(() => {
  const it = single.value || series.value?.volumes?.[0];
  if (!it && !series.value) return [];
  const facts = [];
  if (isSingle.value && it) {
    if (it.release_date) facts.push({ label: t('title.facts.released'), value: it.release_date });
    if (isTimeBased(it.media_type) && it.duration) facts.push({ label: t('title.facts.runtime'), value: formatLength(it.duration) });
    if (it.total_pages) facts.push({ label: t('title.facts.pages'), value: n(it.total_pages) });
    if (it.language) facts.push({ label: t('title.facts.language'), value: languageName(it.language) });
    if (it.isbn) facts.push({ label: t('title.facts.isbn'), value: it.isbn });
    if (it.format) facts.push({ label: t('title.facts.format'), value: it.format.toUpperCase() });
    if (it.file_size) facts.push({ label: t('title.facts.fileSize'), value: formatFileSize(it.file_size) });
    if (series.value?.libraryName) facts.push({ label: t('title.facts.library'), value: series.value.libraryName });
    if (it.progress_updated_at) facts.push({ label: t('title.facts.lastOpened'), value: formatDate(it.progress_updated_at) });
  } else if (series.value) {
    if (series.value.libraryName) facts.push({ label: t('title.facts.library'), value: series.value.libraryName });
    facts.push({ label: typed('totalUnits'), value: n(series.value.volumeCount) });
    if (totalDuration.value > 0) facts.push({ label: t('title.facts.totalLength'), value: formatLength(totalDuration.value) });
    if (series.value.totalPages > 0) facts.push({ label: t('title.facts.totalPages'), value: n(series.value.totalPages) });
    // A series whose volumes all say the same language.
    const languages = new Set((series.value.volumes || []).map((v) => v.language || null));
    if (languages.size === 1 && it?.language) facts.push({ label: t('title.facts.language'), value: languageName(it.language) });
    if (it?.format) facts.push({ label: t('title.facts.format'), value: it.format.toUpperCase() });
  }
  return facts;
});

// ─── Watch parties ──────────────────────────────────────────────────────────
const startingParty = ref(false);
const canStartParty = computed(() =>
  customizationStore.partyModeEnabled && isVideoType.value && !!series.value?.nextVolume
);

async function startWatchParty() {
  startingParty.value = true;
  try {
    const party = await startParty(series.value.nextVolume.id);
    router.push(`/party/${party.code}`);
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.partyFailed'));
  } finally {
    startingParty.value = false;
  }
}

// A new page clears these first (fetchSeriesData); a refresh keeps them up until the answer.
async function loadFilmCollection(itemId) {
  try {
    const res = await api.get(`/items/${itemId}/collection`);
    if (series.value?.volumes?.some((v) => v.id === itemId)) filmCollection.value = res.data?.collection || null;
  } catch (e) {
    // No collection data: the page shows just the library's own films.
  }
}

async function loadCredits(itemId) {
  if (!itemId) return;
  try {
    const res = await api.get(`/items/${itemId}/credits`);
    if (series.value?.volumes?.some((v) => v.id === itemId)) credits.value = res.data?.credits || null;
  } catch (e) {
    // No credits is fine: the page falls back to the names in the metadata.
  }
}

// ─── Data Fetching ──────────────────────────────────────────────────────────
// Every load bumps loadId, so a slow answer for the last page never lands on this one.
let loadId = 0;
// Reloading the same page refreshes in place; only a different or failed page shows the spinner.
let shownPage = null;
function pageKey() {
  return JSON.stringify([route.params.seriesName, route.params.id, route.query.library, route.query.type]);
}

async function fetchSeriesData() {
  const id = ++loadId;
  const page = pageKey();
  if (page !== shownPage || !series.value || error.value) {
    shownPage = null;
    loading.value = true;
    series.value = null;
    extrasList.value = [];
    collection.value = null;
    credits.value = null;
    filmCollection.value = null;
    overviewExpanded.value = false;
  }
  error.value = null;

  try {
    const seriesParam = route.params.seriesName;
    const itemIdParam = route.params.id;

    if (seriesParam) {
      const decodedName = decodeURIComponent(seriesParam);
      const res = await api.get(`/items/series/${encodeURIComponent(decodedName)}`, {
        params: { library: route.query.library || undefined, type: route.query.type || undefined }
      });
      if (id !== loadId) return;
      series.value = res.data.series;
      shownPage = page;
      extrasList.value = res.data.series?.extras || [];
      // A show's episodes share the show's credits. A movie collection has none of its
      // own (each film has its page), unless the library only holds one of its films.
      const vols = res.data.series?.volumes || [];
      const type = res.data.series?.mediaType;
      if (vols.length && (type === 'show' || type === 'anime' || (type === 'movie' && vols.length === 1))) {
        loadCredits(vols[0].id);
      } else credits.value = null;
      if (type === 'movie' && vols.length) loadFilmCollection(vols[0].id);
      else filmCollection.value = null;
    } else if (itemIdParam) {
      const itemRes = await api.get(`/items/${itemIdParam}`);
      if (id !== loadId) return;
      const item = itemRes.data.item;

      if (item) {
        // A title with no series gets the same page, as a series of one.
        series.value = {
          standalone: true,
          id: item.id,
          mediaType: item.media_type,
          libraryId: item.library_id,
          description: item.description || null,
          genres: item.genres || null,
          themes: item.themes || null,
          artists: item.artists || null,
          publisher: item.publisher || null,
          status: item.status || null,
          release_date: item.release_date || null,
          name: item.title,
          author: item.author || 'Unknown Author',
          volumeCount: 1,
          totalPages: item.total_pages || 0,
          readCount: item.is_finished ? 1 : 0,
          skippedCount: 0,
          inProgressCount: !item.is_finished && item.progress_percent > 0 ? 1 : 0,
          unreadCount: item.is_finished || item.progress_percent > 0 ? 0 : 1,
          overallProgress: item.is_finished ? 100 : (item.progress_percent || 0),
          libraryName: item.library_name || null,
          format: item.format || null,
          // An offloaded title has nothing to play.
          nextVolume: item.offloaded_at ? null : item,
          offloadedCount: item.offloaded_at ? 1 : 0,
          volumes: [item]
        };
        shownPage = page;
        // Its extras, and the collection it's part of (if any), load alongside.
        if (isVideo(item.media_type)) loadCredits(item.id);
        else credits.value = null;
        if (item.media_type === 'movie') loadFilmCollection(item.id);
        else filmCollection.value = null;
        api.get(`/items/${item.id}/extras`)
          .then((r) => { if (series.value?.id === item.id) extrasList.value = r.data.extras || []; })
          .catch(() => {});
        if (item.series) {
          api.get(`/items/series/${encodeURIComponent(item.series)}`, { params: { library: item.library_id, type: item.media_type } })
            .then((r) => {
              if (series.value?.id === item.id) collection.value = (r.data.series?.volumeCount || 0) > 1 ? r.data.series : null;
            })
            .catch(() => {});
        } else collection.value = null;
      } else {
        error.value = t('title.errors.notFound');
      }
    } else {
      error.value = t('title.errors.noSeries');
    }
  } catch (err) {
    if (id !== loadId) return;
    console.error('Failed to load series:', err);
    error.value = err.response?.data?.error || t('title.errors.loadFailed');
  } finally {
    if (id === loadId) loading.value = false;
  }
}

// ─── Batch Actions ──────────────────────────────────────────────────────────
async function markAllAsRead() {
  if (!series.value || !series.value.name) return;
  if (series.value.standalone) return toggleVolumeReadStatus(series.value.volumes[0]);
  const confirmed = await dialog.confirm({
    title: typed('markAllTitle'),
    message: typed('markEveryConfirm', { name: series.value.name }),
    confirmText: typed('markAllDone')
  });
  if (!confirmed) return;

  actionLoading.value = true;
  try {
    await api.post(`/items/series/${encodeURIComponent(series.value.name)}/mark-read`, null, { params: seriesScopeParams() });
    await fetchSeriesData();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.markAllFailed'));
  } finally {
    actionLoading.value = false;
  }
}

async function markAllAsUnread() {
  if (!series.value || !series.value.name) return;
  if (series.value.standalone) {
    const only = series.value.volumes[0];
    if (only.is_finished) return toggleVolumeReadStatus(only);
    try {
      await api.post(`/progress/${only.id}`, { isFinished: 0, progressPercent: 0, currentPage: 0, currentTime: 0, totalPages: only.total_pages || 0, mark: true });
    } catch (err) {
      dialog.alert(err.response?.data?.error || t('title.errors.resetFailed'));
      return;
    }
    return fetchSeriesData();
  }
  const confirmed = await dialog.confirm({
    title: t('title.reset.title'),
    message: t('title.reset.message', { name: series.value.name }),
    confirmText: t('title.reset.confirm'),
    danger: true
  });
  if (!confirmed) return;

  actionLoading.value = true;
  try {
    await api.post(`/items/series/${encodeURIComponent(series.value.name)}/mark-unread`, null, { params: seriesScopeParams() });
    await fetchSeriesData();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.resetFailed'));
  } finally {
    actionLoading.value = false;
  }
}

// ─── Skipped volumes ────────────────────────────────────────────────────────
// "Skipped" = the reader chose to pass over a volume (usually: watched the anime for it).
// It only applies to volumes not read; reading one clears the skip server-side.
function isSkipped(vol) {
  return !vol.is_finished && !!vol.is_skipped;
}

// Read + skipped: how much of the series is behind the reader.
const coveredCount = computed(() => (series.value?.readCount || 0) + (series.value?.skippedCount || 0));

// The reader's previous/next volume jumps step over skipped volumes (the one open stays).
const readerVolumes = computed(() => (series.value?.volumes || []).filter(
  (v) => !isSkipped(v) || v.id === activeReadingItem.value?.id
));

async function setSkipped(vols, skipped) {
  const ids = vols.map((v) => v.id);
  if (!ids.length) return;
  actionLoading.value = true;
  try {
    for (const v of vols) v.is_skipped = skipped ? 1 : 0; // optimistic
    await api.post('/progress/skip', { itemIds: ids, skipped });
    await fetchSeriesData();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.skipFailed'));
    await fetchSeriesData();
  } finally {
    actionLoading.value = false;
  }
}

function toggleVolumeSkipped(vol) {
  return setSkipped([vol], !isSkipped(vol));
}

// "Skip through volume N": every unread volume up to and including N, in reading order.
const showSkipDialog = ref(false);
const skipThroughId = ref('');
const orderedVolumes = computed(() => [...(series.value?.volumes || [])].sort((a, b) => {
  if (a.volume == null && b.volume == null) return a.title.localeCompare(b.title, undefined, { numeric: true });
  if (a.volume == null) return 1;
  if (b.volume == null) return -1;
  return a.volume - b.volume;
}));
const volumesToSkip = computed(() => {
  const idx = orderedVolumes.value.findIndex((v) => v.id === skipThroughId.value);
  if (idx < 0) return [];
  return orderedVolumes.value.slice(0, idx + 1).filter((v) => !v.is_finished && !isSkipped(v));
});

function volumeLabel(v) {
  return entryLabel(v);
}

// "Vol 1 – Vol 3" (or just "Vol 2") for the skip dialog's summary.
const skipRange = computed(() => {
  const vols = volumesToSkip.value;
  if (!vols.length) return '';
  return vols.length > 1 ? `${volumeLabel(vols[0])} – ${volumeLabel(vols[vols.length - 1])}` : volumeLabel(vols[0]);
});

function openSkipDialog() {
  // Default to the volume just before where they are now.
  const next = series.value?.nextVolume;
  const idx = next ? orderedVolumes.value.findIndex((v) => v.id === next.id) : -1;
  skipThroughId.value = orderedVolumes.value[Math.max(0, idx)]?.id || '';
  showSkipDialog.value = true;
}

async function confirmSkipThrough() {
  const vols = volumesToSkip.value;
  showSkipDialog.value = false;
  await setSkipped(vols, true);
}

async function clearAllSkips() {
  const vols = (series.value?.volumes || []).filter(isSkipped);
  showSkipDialog.value = false;
  await setSkipped(vols, false);
}

// ─── Single Volume Read/Unread Toggle ───────────────────────────────────────
async function toggleVolumeReadStatus(vol) {
  try {
    const newFinished = vol.is_finished ? 0 : 1;
    vol.is_finished = newFinished;
    if (newFinished) {
      vol.progress_percent = 100;
      vol.current_page = vol.total_pages || 1;
    } else {
      vol.progress_percent = 0;
      vol.current_page = 0;
    }

    await api.post(`/progress/${vol.id}`, {
      isFinished: newFinished,
      progressPercent: newFinished ? 100 : 0,
      currentPage: newFinished ? (vol.total_pages || 1) : 0,
      totalPages: vol.total_pages || 1,
      mark: true
    });
    if (newFinished) offerMarkEarlier(vol);

    await fetchSeriesData();
  } catch (err) {
    console.error('Failed to toggle volume read status:', err);
    await fetchSeriesData();
  }
}

// ─── Mark read up to here ───────────────────────────────────────────────────
// Finishing an entry with unfinished ones before it offers to mark those too, without blocking.
const markEarlier = ref(null); // { vol, ids }
let markEarlierTimer = null;
function earlierUnfinished(vol) {
  const list = orderedVolumes.value;
  const idx = list.findIndex((v) => v.id === vol.id);
  if (idx <= 0) return [];
  // Specials (season 0) sort first; watching S2E3 doesn't mean you've watched them.
  const isEpisode = vol.media_type === 'show' || vol.media_type === 'anime';
  const special = (v) => isEpisode && v.volume != null && v.volume < 1;
  return list.slice(0, idx).filter((v) => !v.is_finished && (special(vol) || !special(v)));
}
function offerMarkEarlier(vol) {
  if (vol.media_type === 'movie' || isSingle.value) return;
  const ids = earlierUnfinished(vol).map((v) => v.id);
  clearTimeout(markEarlierTimer);
  markEarlier.value = ids.length ? { vol, ids } : null;
  if (ids.length) markEarlierTimer = setTimeout(() => { markEarlier.value = null; }, 12000);
}
async function confirmMarkEarlier() {
  const offer = markEarlier.value;
  markEarlier.value = null;
  clearTimeout(markEarlierTimer);
  if (!offer) return;
  try {
    await api.post('/progress/finish', { itemIds: offer.ids, finished: true });
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.markEarlierFailed'));
  }
  await fetchSeriesData();
}

// ─── Reader Actions ─────────────────────────────────────────────────────────
// Clicking an entry: in a movie collection opens the film's page, otherwise the reader/player.
function openEntry(vol) {
  if (vol.media_type === 'movie' && !isSingle.value) {
    router.push(`/title/${vol.id}`);
  } else {
    openVolumeReader(vol);
  }
}

// One entry point for every type: comics page-by-page, EPUBs in the book reader, audio in
// the global player, video in the player here, and anything else in a new tab.
function openVolumeReader(vol) {
  // Offloaded: its file was removed to free space. Say so instead of a player error.
  if (vol.offloaded_at) {
    dialog.alert({
      title: t('title.status.offloaded'),
      message: t('title.offloaded.dialogMessage', { title: vol.title })
    });
    return;
  }
  const kind = downloadKind(vol);
  if (vol.media_type === 'audiobook' || vol.media_type === 'podcast') {
    player.playItem(vol);
  } else if (isVideo(vol.media_type)) {
    // Pressing Play: the opening sequence first, if the admin has one on. (The player's own
    // "next episode" swaps activeVideoItem directly, so autoplay never replays it.)
    if (customizationStore.playsIntroBefore(vol)) introFor.value = vol;
    activeVideoItem.value = vol;
  } else if (kind === 'pages') {
    activeReadingItem.value = vol;
  } else if (readsAsEpub(vol)) {
    activeEpubItem.value = vol;
  } else {
    window.open(bookFileUrl(vol.id), '_blank');
  }
}

function handleSwitchVolume(nextVol) {
  activeReadingItem.value = nextVol;
}

async function handleReaderClose() {
  activeReadingItem.value = null;
  await fetchSeriesData();
}

// ─── Ratings ────────────────────────────────────────────────────────────────
// Which volume/episode the header's rating strip is for. Defaults to the one you're on;
// on a single title it's simply that title.
const ratingVolumeId = ref(null);
const heroRatingEl = ref(null);

const heroRatingItem = computed(() => {
  const vols = series.value?.volumes || [];
  return vols.find((v) => v.id === ratingVolumeId.value) || series.value?.nextVolume || vols[0] || null;
});

const heroRatingLabel = computed(() => {
  const vol = heroRatingItem.value;
  if (!vol || (series.value?.volumes?.length || 0) <= 1) return '';
  // "Rate Vol 3", "Rate S1 · E2", "Rate The Empire Strikes Back".
  return t('title.rating.rateEntry', { label: entryLabel(vol) });
});

function openRating(vol) {
  ratingVolumeId.value = vol.id;
  heroRatingEl.value?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function handleRated({ itemId, rating }) {
  const vol = series.value?.volumes?.find((v) => v.id === itemId);
  if (vol) vol.user_rating = rating;
  if (series.value?.nextVolume?.id === itemId) series.value.nextVolume.user_rating = rating;
}

// ─── Phone status filter ────────────────────────────────────────────────────
const showFilterSheet = ref(false);
const activeFilterTabEntry = computed(() => filterTabs.value.find((t) => t.id === activeFilterTab.value) || filterTabs.value[0]);
const activeFilterLabel = computed(() => activeFilterTabEntry.value?.label || t('common.all'));
const activeFilterCount = computed(() => activeFilterTabEntry.value?.count ?? 0);

// ─── Phone action sheet for one volume ──────────────────────────────────────
const sheetVolume = ref(null);
const sheetEl = ref(null);

function openVolumeSheet(vol) {
  sheetVolume.value = vol;
  nextTick(() => sheetEl.value?.focus());
}

function closeVolumeSheet() {
  sheetVolume.value = null;
}

// Close first, so the sheet slides away while the action (a reader, a modal, the rating
// bar scrolling into view) takes over. The volume is read before closing clears it.
function sheetRun(action) {
  const vol = sheetVolume.value;
  closeVolumeSheet();
  if (vol) action(vol);
}

// ─── Bookmarks ──────────────────────────────────────────────────────────────
function openBookmarks(vol) {
  selectedBookmarksItem.value = vol;
  showBookmarksModal.value = true;
}

function handleMangaJump({ item, page }) {
  showBookmarksModal.value = false;
  activeReadingItem.value = { ...item, initialPage: page };
}

// ─── Navigation Helpers ─────────────────────────────────────────────────────
// history.state.back is the previous in-app page; history.length also counts other sites.
function goBack() {
  if (window.history.state?.back) {
    router.back();
  } else {
    goBackToType();
  }
}

function goBackToType() {
  router.push({ path: '/', query: { type: mediaType.value } });
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  try {
    // SQLite timestamps are UTC without a zone marker; Date would read them as local time.
    const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr) ? `${dateStr.replace(' ', 'T')}Z` : dateStr);
    const now = new Date();
    const diffDays = Math.floor((now - date) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) return t('title.date.today');
    if (diffDays === 1) return t('title.date.yesterday');
    if (diffDays < 7) return relative(-diffDays, 'day');
    return d(date, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch (e) {
    return dateStr;
  }
}

function formatFileSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1000) return n(mb / 1024, { style: 'unit', unit: 'gigabyte', minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return n(Math.round(mb), { style: 'unit', unit: 'megabyte' });
}

watch(() => [route.params.seriesName, route.params.id], () => {
  fetchSeriesData();
});

// ─── Editions, chapters and Up Next ─────────────────────────────────────────
const chapterEditorItem = ref(null);
const editionLinkItem = ref(null);
const companion = ref(null);
const customFields = ref([]);
const switching = ref(false);
let companionRequest = 0;
async function loadCompanion() {
  const id = ++companionRequest;
  const it = single.value;
  companion.value = null;
  customFields.value = [];
  if (!it || !['book', 'audiobook'].includes(it.media_type)) return;
  try {
    // The series page's copy of a title has neither; the item's own route has both.
    const [comp, full] = await Promise.all([
      api.get(`/items/${it.id}/companion`),
      it.media_type === 'book' ? api.get(`/items/${it.id}`) : Promise.resolve(null)
    ]);
    if (id !== companionRequest) return;
    companion.value = comp.data;
    const fields = full?.data?.item?.custom_fields;
    customFields.value = Array.isArray(fields) ? fields : [];
  } catch {
    if (id === companionRequest) companion.value = null;
  }
}
watch(() => single.value?.id, loadCompanion, { immediate: true });

async function queueTitle(item, next) {
  try {
    await player.addToQueue(item, { next });
  } catch (err) {
    dialog.alert(err.response?.data?.error || err.message);
  }
}

// Carries the place across (the server maps it) and opens the other edition there.
async function switchEdition() {
  const it = single.value;
  if (!it || !companion.value?.companion) return;
  switching.value = true;
  try {
    const res = await api.post(`/items/${it.id}/companion/handoff`);
    const other = companion.value.companion;
    if (isListen(other.media_type)) {
      player.playItem({ ...other, current_time: res.data.position.seconds }, res.data.position.seconds);
    } else {
      if (player.currentItem?.id === it.id && player.isPlaying) player.togglePlay();
      openVolumeReader({ ...other, progress_percent: res.data.position.percent, current_page_cfi: null, is_finished: 0 });
    }
  } catch (err) {
    dialog.alert(err.response?.data?.error || err.message);
  } finally {
    switching.value = false;
  }
}

// /title/:id?open=1 (from the player's "Read the ebook") opens the reader once the page loads.
watch(() => [single.value?.id, route.query.open], ([id, open]) => {
  if (!id || !open) return;
  const it = single.value;
  router.replace({ query: { ...route.query, open: undefined } });
  openVolumeReader(it);
});

// ─── Kids Mode (editors) ─────────────────────────────────────────────────────
// A series is added as a whole; a standalone title on its own.
const kidsStatus = ref(null);
const kidsBusy = ref(false);
let kidsRequest = 0;
function kidsTarget() {
  const s = series.value;
  if (!s) return null;
  if (s.standalone) return { itemId: s.id };
  const libraryId = s.libraryId || s.volumes?.[0]?.library_id;
  return libraryId ? { libraryId, series: s.name } : null;
}
async function loadKidsStatus() {
  const id = ++kidsRequest;
  kidsStatus.value = null;
  const target = kidsTarget();
  if (!authStore.isEditor || !target) return;
  try {
    const params = target.itemId ? { itemId: target.itemId } : { library: target.libraryId, series: target.series };
    const res = await api.get('/kids/status', { params });
    // The last title's status would point the toggle at its entry.
    if (id === kidsRequest) kidsStatus.value = res.data;
  } catch (err) {
    if (id === kidsRequest) kidsStatus.value = null;
  }
}
const kidsTitle = computed(() => {
  const st = kidsStatus.value;
  if (!st) return '';
  if (st.via === 'library') return t('title.kids.viaLibrary');
  if (st.via === 'series' && series.value?.standalone) return t('title.kids.viaSeries');
  return st.allowed ? t('title.kids.allowed') : t('title.kids.allow');
});
async function toggleKids() {
  const target = kidsTarget();
  const st = kidsStatus.value;
  if (!target || !st || st.via === 'library') return;
  kidsBusy.value = true;
  try {
    if (st.allowed && st.entryId) await api.delete(`/kids/titles/${st.entryId}`);
    else await api.post('/kids/titles', target);
    await loadKidsStatus();
  } catch (err) {
    dialog.alert(err.response?.data?.error || t('title.errors.kidsFailed'));
  } finally {
    kidsBusy.value = false;
  }
}
watch(() => [series.value?.id, series.value?.name, series.value?.libraryId], loadKidsStatus);
watch(() => single.value?.id, loadCompat, { immediate: true });

onMounted(() => {
  fetchSeriesData();
  if (!player.upNext.length) player.loadQueue();
});
</script>

<style scoped>
.safe-top {
  padding-top: max(0rem, env(safe-area-inset-top));
}
</style>
