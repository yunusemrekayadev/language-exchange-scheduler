<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { refreshAll } from '$app/navigation'
  import { page } from '$app/state'
  import { ArrowDown, ArrowRight, ArrowUpRight, Calendar, Check, ChevronRight, Clock, Download, Globe, MapPin, MessageCircle, Plus, X } from '@lucide/svelte'
  import { calendarEvent, compactTime, durations, languages, lengthMinutes, localDateTime, topics, validZone, zones, type Booking, type DomainCode, type Duration, type Language, type Locale, type MySlot, type Partner, type Topic } from '#lib/domain'
  import { copyFor, zoneLabel } from '#lib/copy'
  import type { PageData } from './$types'

  let { data }: { data: PageData } = $props()
  type View = 'discover' | 'sessions' | 'availability'
  type Modal = 'booking' | 'profile' | 'offer' | 'cancel' | 'withdraw'
  type ErrorKey = DomainCode | 'server'

  const sections = ['discover', 'sessions', 'availability'] as const
  let locale = $derived<Locale>(data.locale === 'en' ? 'en' : 'tr')
  let t = $derived(copyFor(locale))
  let view = $derived<View>(page.url.searchParams.get('view') === 'sessions' ? 'sessions' : page.url.searchParams.get('view') === 'availability' ? 'availability' : 'discover')
  let profile = $derived(data.workspace.profile)
  let filter = $state<Language | ''>('')
  let selectedZone = $state<string>()
  let zone = $derived(selectedZone ?? profile?.zone ?? 'Europe/Istanbul')
  let choices = $derived([...new Set([...zones, zone])])
  let now = $state(Date.now())
  let partners = $derived(data.workspace.partners.filter(person => (!filter || person.speaks === filter) && person.slots.some(slot => Date.parse(slot.startsAt) > now)))
  let nextBooking = $derived(data.workspace.bookings.find(item => !item.cancelled && Date.parse(item.startsAt) > now))
  let dialog = $state<HTMLDialogElement>()
  let dialogTitle = $state<HTMLElement>()
  let modal = $state<Modal>()
  let continueAfterProfile = $state<'booking' | 'offer'>()
  let partnerId = $state('')
  let partnerName = $state('')
  let partner = $derived(data.workspace.partners.find(person => person.id === partnerId))
  let availableTimes = $derived(partner?.slots.filter(slot => Date.parse(slot.startsAt) > now) ?? [])
  let slotId = $state('')
  let slot = $derived(availableTimes.find(time => time.id === slotId))
  let selection = $state<Booking | MySlot>()
  let name = $state('')
  let spoken = $state<Language | ''>('')
  let learning = $state<Language | ''>('')
  let start = $state('')
  let duration = $state<Duration>(30)
  let topic = $state<Topic>('daily')
  let busy = $state(false)
  let formError = $state<ErrorKey>()
  let notice = $state<keyof Pick<typeof t, 'sessionSaved' | 'sessionCancelled' | 'offerSaved' | 'withdrawn' | 'profileSaved'>>()

  onMount(() => {
    const saved = localStorage.getItem('exchange.zone')
    if (validZone(saved)) selectedZone = saved
    const timer = setInterval(() => { now = Date.now() }, 20_000)
    return () => clearInterval(timer)
  })
  $effect(() => { document.documentElement.lang = locale })

  function route(section: View, language = locale) {
    return '/' + language + (section === 'discover' ? '' : '?view=' + section)
  }

  function setZone(value: string) {
    if (!validZone(value)) return
    selectedZone = value
    localStorage.setItem('exchange.zone', value)
  }

  function deviceZone() {
    setZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
  }

  function initials(value: string) {
    return value.split(/\s+/).slice(0, 2).map(word => [...word][0]).join('').toLocaleUpperCase(locale)
  }

  function minuteLabel(minutes: number) {
    return t.minutes.replace('{minutes}', String(minutes))
  }

  async function open(mode: Modal) {
    modal = mode
    formError = undefined
    notice = undefined
    await tick()
    if (!dialog?.open) dialog?.showModal()
    dialogTitle?.focus()
  }

  function close() {
    if (busy) return
    dialog?.close()
    modal = undefined
    continueAfterProfile = undefined
    formError = undefined
  }

  function profileDialog() {
    continueAfterProfile = undefined
    void open('profile')
  }

  function choosePartner(member: Partner) {
    partnerId = member.id
    partnerName = member.name
    slotId = member.slots.find(time => Date.parse(time.startsAt) > now)?.id ?? ''
    void open('booking')
  }

  function offerDialog() {
    start = ''
    if (profile) void open('offer')
    else {
      continueAfterProfile = 'offer'
      void open('profile')
    }
  }

  function confirmAction(mode: 'cancel' | 'withdraw', target: Booking | MySlot) {
    selection = target
    void open(mode)
  }

  async function send(command: Record<string, string | number>, message: typeof notice) {
    if (busy) return false
    busy = true
    formError = undefined
    try {
      const response = await fetch('/api/commands', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-exchange-request': '1' }, body: JSON.stringify(command),
      })
      if (!response.ok) {
        const { code } = await response.json().catch(() => ({ code: 'server' })) as { code: string }
        formError = Object.hasOwn(t.errors, code) ? code as ErrorKey : 'server'
        if (['slot_taken', 'schedule_conflict', 'not_found', 'unavailable'].includes(code)) {
          await refreshAll()
          if (!slot) slotId = ''
        }
        return false
      }
      await refreshAll()
      notice = message
      return true
    } catch {
      formError = 'server'
      return false
    } finally {
      busy = false
    }
  }

  async function submitProfile() {
    const next = continueAfterProfile
    if (await send({ action: 'profile', name, speaks: spoken, learns: learning, zone }, 'profileSaved')) {
      continueAfterProfile = undefined
      if (next) await open(next)
      else close()
    }
  }

  async function submitBooking() {
    if (!slot || busy) return
    if (!profile) {
      continueAfterProfile = 'booking'
      await open('profile')
      return
    }
    if (await send({ action: 'book', id: slot.id }, 'sessionSaved')) close()
    else if (formError === 'profile_required') {
      continueAfterProfile = 'booking'
      await open('profile')
    }
  }

  async function submitOffer() {
    if (await send({ action: 'offer', zone, start, duration, topic }, 'offerSaved')) close()
  }

  async function submitConfirmation() {
    const target = selection
    if (modal === 'cancel' && target && 'bookingId' in target) {
      if (await send({ action: 'cancel', id: target.bookingId }, 'sessionCancelled')) close()
    } else if (modal === 'withdraw' && target) {
      if (await send({ action: 'withdraw', id: target.id }, 'withdrawn')) close()
    }
  }

  function download(entry: Booking) {
    const file = new Blob([calendarEvent({ ...entry, id: entry.bookingId }, t.title + ' · ' + entry.partnerName)], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(file)
    const anchor = document.createElement('a')
    anchor.download = 'language-exchange.ics'
    anchor.href = url
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
</script>

<svelte:head>
  <title>{t.title}</title>
  <meta name="description" content={t.tagline} />
  <link rel="alternate" hreflang="en" href="/en" />
  <link rel="alternate" hreflang="tr" href="/tr" />
</svelte:head>

<a class="skip" href="#main">{t.skip}</a>
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href={route('discover')}>
      <img src="/mark.svg" width="41" height="41" alt="" />
      <span>Language<span>Exchange</span></span>
    </a>
    <nav class="nav" aria-label={t.navigation}>
      {#each sections as section}
        <a href={route(section)} aria-current={view === section ? 'page' : undefined}>{t[section]}</a>
      {/each}
    </nav>
    <div class="header-tools">
      <nav class="lang" aria-label={t.language}>
        <a href={route(view, 'tr')} lang="tr" hreflang="tr" aria-current={locale === 'tr' ? 'page' : undefined}>Türkçe</a>
        <a href={route(view, 'en')} lang="en" hreflang="en" aria-current={locale === 'en' ? 'page' : undefined}>English</a>
      </nav>
      {#if profile}
        <span class="account-avatar" title={profile.name}><span aria-hidden="true">{initials(profile.name)}</span><span class="sr-only">{profile.name}</span></span>
      {:else}
        <button class="button primary account" type="button" onclick={profileDialog}>{t.profile}</button>
      {/if}
    </div>
  </div>
</header>

<main id="main" class="wrap main" tabindex="-1">
  <p class="sr-only" role="status">{notice ? t[notice] : ''}</p>
  {#if data.unavailable}
    <p class="alert" role="alert">{t.unavailable}</p>
  {/if}
  {#if view === 'discover'}
    <section class="hero" aria-labelledby="hero-title">
      <div class="hero-content">
        <p class="hero-kicker"><MessageCircle size={16} aria-hidden="true" /> {t.heroLabel}</p>
        <h1 id="hero-title">{t.heroLead}<br /><em>{t.heroEmphasis}</em></h1>
        <p class="hero-description">{t.heroCopy}</p>
        <div class="hero-actions">
          <a class="button primary" href="#partners">{t.browse}<ArrowDown size={17} aria-hidden="true" /></a>
          <a class="button secondary" href={route('availability')}>{t.offer}</a>
        </div>
      </div>
      <div class="hero-photo"><img src="/images/conversation.webp" width="1150" height="767" alt="" fetchpriority="high" /></div>
    </section>
  {/if}

  <div class="content-grid" class:inner-page={view !== 'discover'}>
    <div class="content">
      {#if view === 'discover'}
        <section id="partners" aria-labelledby="partners-title">
          <div class="section-heading">
            <div><h2 id="partners-title">{t.partners}</h2><p>{t.partnersCopy}</p></div>
            <select class="filter-select" aria-label={t.languageFilter} bind:value={filter}>
              <option value="">{t.allLanguages}</option>
              {#each languages as language}<option value={language}>{t.languages[language]}</option>{/each}
            </select>
          </div>
          {#if partners.length}
            <div class="partner-grid">
              {#each partners as person (person.id)}
                {@const next = person.slots.find(item => Date.parse(item.startsAt) > now)!}
                <article class="card partner">
                  <div class="partner-info">
                    <span class={'portrait portrait-' + person.avatar} aria-hidden="true">{initials(person.name)}</span>
                    <div><h3>{person.name}</h3><p><MapPin size={14} aria-hidden="true" />{zoneLabel(person.zone, locale)}</p></div>
                  </div>
                  <div class="paired-languages">
                    <span><b>{t.speaks}</b> {t.languages[person.speaks]}</span><span><b>{t.learns}</b> {t.languages[person.learns]}</span>
                  </div>
                  <div class="partner-footer">
                    <div><span>{t.next}</span><time datetime={next.startsAt}>{localDateTime(next.startsAt, locale, zone)}</time></div>
                    <button class="button subtle" type="button" aria-label={t.times + ' · ' + person.name} onclick={() => choosePartner(person)}>{t.times}<ArrowUpRight size={16} aria-hidden="true" /></button>
                  </div>
                </article>
              {/each}
            </div>
          {:else if !data.unavailable}
            <p class="card empty">{t.noPartners}</p>
          {/if}
        </section>
      {:else if view === 'sessions'}
        <section aria-labelledby="sessions-title">
          <div class="section-heading"><div><h1 id="sessions-title">{t.sessions}</h1><p>{t.sessionCopy}</p></div></div>
          {#if !profile}
            <div class="card empty session-empty"><Calendar size={23} aria-hidden="true" /><p>{t.introProfile}</p><button type="button" class="button primary" onclick={profileDialog}>{t.profile}</button></div>
          {:else if !data.workspace.bookings.length}
            <div class="card empty session-empty"><Calendar size={23} aria-hidden="true" /><p>{t.noSession}</p><a class="button primary" href={route('discover')}>{t.browse}</a></div>
          {:else}
            <ul class="schedule-list">
              {#each data.workspace.bookings as booking (booking.bookingId)}
                {@const finished = Date.parse(booking.startsAt) <= now}
                <li class="card schedule-row">
                  <span class="square-icon"><MessageCircle size={21} aria-hidden="true" /></span>
                  <div class="schedule-copy">
                    <h2>{booking.partnerName}</h2>
                    <p>{t.topics[booking.topic]} · {minuteLabel(lengthMinutes(booking))}</p>
                    <p>{t.yours} <time datetime={booking.startsAt}>{localDateTime(booking.startsAt, locale, zone)}</time> · {zoneLabel(zone, locale)}</p>
                    <p>{t.theirs} <time datetime={booking.startsAt}>{localDateTime(booking.startsAt, locale, booking.partnerZone)}</time> · {zoneLabel(booking.partnerZone, locale)}</p>
                  </div>
                  <div class="schedule-actions">
                    <span class="pill" class:inactive={booking.cancelled || finished}>{booking.cancelled ? t.cancelled : finished ? t.past : t.active}</span>
                    {#if !booking.cancelled && !finished}
                      <button class="button secondary" type="button" onclick={() => download(booking)}><Download size={16} aria-hidden="true" />{t.calendar}</button>
                      <button class="text-button danger" type="button" onclick={() => confirmAction('cancel', booking)}>{t.cancelButton}</button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {:else}
        <section aria-labelledby="availability-title">
          <div class="section-heading">
            <div><h1 id="availability-title">{t.availability}</h1><p>{t.availabilityCopy}</p></div>
            {#if profile}<button class="button primary" type="button" onclick={offerDialog}><Plus size={17} aria-hidden="true" />{t.addTime}</button>{/if}
          </div>
          {#if !profile}
            <div class="card empty session-empty"><Clock size={23} aria-hidden="true" /><p>{t.introProfile}</p><button type="button" class="button primary" onclick={offerDialog}>{t.profile}</button></div>
          {:else if !data.workspace.availability.length}
            <p class="card empty">{t.emptyOffer}</p>
          {:else}
            <ul class="schedule-list">
              {#each data.workspace.availability as time (time.id)}
                <li class="card schedule-row">
                  <span class="square-icon"><Clock size={20} aria-hidden="true" /></span>
                  <div class="schedule-copy"><h2>{t.topics[time.topic]}</h2><p><time datetime={time.startsAt}>{localDateTime(time.startsAt, locale, zone)}</time> · {minuteLabel(lengthMinutes(time))}</p></div>
                  <div class="schedule-actions"><span class="pill" class:inactive={!time.reserved}>{time.reserved ? t.reserved : t.open}</span>
                    {#if !time.reserved}<button type="button" class="text-button danger" onclick={() => confirmAction('withdraw', time)}>{t.withdraw}</button>{/if}
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
        </section>
      {/if}
    </div>
    <aside class="schedule-aside">
      <section class="card zone-card" aria-labelledby="zone-title">
        <div class="aside-heading"><span class="square-icon"><Globe size={20} aria-hidden="true" /></span><h2 id="zone-title">{t.localZone}</h2></div>
        <p>{t.zoneCopy}</p>
        <select aria-labelledby="zone-title" value={zone} onchange={(event) => setZone(event.currentTarget.value)}>
          {#each choices as value}<option value={value}>{zoneLabel(value, locale)} · {value}</option>{/each}
        </select>
        <button class="text-button" type="button" onclick={deviceZone}>{t.useDevice}</button>
      </section>
      {#if view !== 'sessions'}
        <section class="card next-card" aria-labelledby="next-title">
          <div class="aside-heading"><span class="square-icon peach"><Calendar size={20} aria-hidden="true" /></span><h2 id="next-title">{t.upcoming}</h2></div>
          {#if nextBooking}
            <strong>{nextBooking.partnerName}</strong><p><time datetime={nextBooking.startsAt}>{localDateTime(nextBooking.startsAt, locale, zone)}</time></p>
          {:else}<p>{t.noSession}</p>{/if}
          <a class="text-button" href={route('sessions')}>{t.showSessions}<ChevronRight size={16} aria-hidden="true" /></a>
        </section>
      {/if}
    </aside>
  </div>
</main>
<footer class="site-footer"><div class="wrap footer-inner"><span>LanguageExchange</span>{#if data.workspace.partners.some(person => person.id.startsWith('85100000-0000-4000-8000-'))}<small>{t.demo}</small>{/if}</div></footer>

<dialog bind:this={dialog} class="dialog" aria-labelledby="modal-title" oncancel={(event) => { event.preventDefault(); close() }}>
  <div class="dialog-content">
    <button type="button" class="icon-button close" aria-label={t.close} disabled={busy} onclick={close}><X size={22} aria-hidden="true" /></button>
    <div class="square-icon"><Calendar size={21} aria-hidden="true" /></div>
    <h2 id="modal-title" bind:this={dialogTitle} tabindex="-1">{modal === 'booking' ? t.dialogBook.replace('{name}', partnerName) : modal === 'profile' ? t.profile : modal === 'offer' ? t.addTime : modal === 'withdraw' ? t.withdraw : t.cancelButton}</h2>
    {#if formError}<p class="alert" role="alert">{t.errors[formError]}</p>{/if}
    {#if modal === 'profile'}
      <p class="dialog-copy">{t.profileExplain}</p>
      <form class="form" onsubmit={(event) => { event.preventDefault(); void submitProfile() }}>
        <label for="profile-name">{t.displayName}</label>
        <input id="profile-name" bind:value={name} required minlength="2" maxlength="60" autocomplete="nickname" />
        <div class="form-columns">
          <div><label for="speaks">{t.speaks}</label><select id="speaks" bind:value={spoken} required><option value="">{t.chooseLanguage}</option>{#each languages as language}<option value={language}>{t.languages[language]}</option>{/each}</select></div>
          <div><label for="learns">{t.learns}</label><select id="learns" bind:value={learning} required><option value="">{t.chooseLanguage}</option>{#each languages as language}<option value={language}>{t.languages[language]}</option>{/each}</select></div>
        </div>
        <label for="profile-zone">{t.homeZone}</label>
        <select id="profile-zone" value={zone} onchange={(event) => setZone(event.currentTarget.value)}>{#each choices as value}<option value={value}>{zoneLabel(value, locale)} · {value}</option>{/each}</select>
        <button class="button primary" type="submit" disabled={busy}>{busy ? t.working : t.save}<ArrowRight size={17} aria-hidden="true" /></button>
      </form>
    {:else if modal === 'booking'}
      <p class="dialog-copy">{t.bookCopy}</p>
      {#if availableTimes.length}
        <form class="form" onsubmit={(event) => { event.preventDefault(); void submitBooking() }}>
          <label for="slot">{t.selectTime}</label>
          <select id="slot" bind:value={slotId} required>
            <option value="">{t.selectTime}</option>
            {#each availableTimes as time (time.id)}<option value={time.id}>{localDateTime(time.startsAt, locale, zone)} · {minuteLabel(lengthMinutes(time))}</option>{/each}
          </select>
          {#if slot && partner}
            <div class="time-comparison">
              <div><span>{t.yours} · {zoneLabel(zone, locale)}</span><time datetime={slot.startsAt}>{localDateTime(slot.startsAt, locale, zone)}–{compactTime(slot.endsAt, locale, zone)}</time></div>
              <div><span>{t.theirs} · {zoneLabel(partner.zone, locale)}</span><time datetime={slot.startsAt}>{localDateTime(slot.startsAt, locale, partner.zone)}–{compactTime(slot.endsAt, locale, partner.zone)}</time></div>
            </div>
            <p class="dialog-topic">{t.topics[slot.topic]} · {minuteLabel(lengthMinutes(slot))}</p>
          {/if}
          <button type="submit" class="button primary" disabled={busy || !slot}>{busy ? t.working : profile ? t.confirm : t.profile}<Check size={17} aria-hidden="true" /></button>
        </form>
      {:else}<p class="dialog-copy">{t.noSlots}</p>{/if}
    {:else if modal === 'offer'}
      <p class="dialog-copy">{t.localZone} · {zoneLabel(zone, locale)}</p>
      <form class="form" onsubmit={(event) => { event.preventDefault(); void submitOffer() }}>
        <label for="start">{t.start}</label>
        <input id="start" type="datetime-local" bind:value={start} required />
        <div class="form-columns">
          <div><label for="duration">{t.duration}</label><select id="duration" bind:value={duration}>{#each durations as value}<option value={value}>{minuteLabel(value)}</option>{/each}</select></div>
          <div><label for="topic">{t.topic}</label><select id="topic" bind:value={topic}>{#each topics as value}<option value={value}>{t.topics[value]}</option>{/each}</select></div>
        </div>
        <button class="button primary" type="submit" disabled={busy}>{busy ? t.working : t.publish}<Plus size={17} aria-hidden="true" /></button>
      </form>
    {:else if modal === 'cancel' || modal === 'withdraw'}
      <p class="dialog-copy">{modal === 'cancel' ? t.cancelPrompt : t.withdrawPrompt}</p>
      <div class="confirm-actions">
        <button class="button secondary" type="button" disabled={busy} onclick={close}>{t.back}</button>
        <button class="button destructive" type="button" disabled={busy} onclick={submitConfirmation}>{modal === 'cancel' ? t.cancelButton : t.withdraw}</button>
      </div>
    {/if}
  </div>
</dialog>
