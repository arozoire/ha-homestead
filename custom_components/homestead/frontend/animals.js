// Animal cards: a name and photos for the animals followed one by one, on top of the yard's counts.
// Methods of the panel (see mixin in core.js).

const V = new URL(import.meta.url).search;
const {
  ANIMALS,
  LEAVE_ICONS,
  h,
  today,
} = await import(`./core.js${V}`);

class AnimalMethods {
  _animalCard(id) {
    return id ? (this._data.animal_cards || []).find((c) => c.id === id) || null : null;
  }

  _cardIcon(card) {
    return ANIMALS[card.animal || "hens"] || "🐾";
  }

  /** Cards of a yard and its sub-zones: present ones first, then the departed (faded). */
  _yardCards(zoneIds) {
    return (this._data.animal_cards || [])
      .filter((c) => zoneIds.has(c.zone_id))
      .sort((a, b) => !!a.left_on - !!b.left_on || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  /** The latest photo of a card as a small square, or its animal's emoji. */
  _cardCover(card, className = "card-cover") {
    const photos = this._planPhotos(card.id);
    const last = photos[photos.length - 1];
    const box = h("span", { className }, this._cardIcon(card));
    if (last) this._photoUrl(last.id, true).then((url) => box.replaceChildren(h("img", { src: url, alt: "" })));
    return box;
  }

  /** In the yard: "🐾 Our animals", one tile per card, and ＋ Card. Hidden while there is none and the yard has many animals. */
  _animalCardsBox(zone, zoneIds, count) {
    const cards = this._yardCards(zoneIds);
    const present = cards.filter((c) => !c.left_on);
    const gone = cards.filter((c) => c.left_on);
    const showGone = !!this._showGoneCards?.[zone.id];
    const add = h("button", { type: "button", className: "card-tile add", onclick: () => this._cardSheet(null, zone.id) }, h("span", { className: "card-cover" }, "＋"), h("span", {}, this.t("cardNew")));
    if (!cards.length && count > 12) {
      return h("div", { className: "row" }, h("button", { type: "button", className: "link", onclick: () => this._cardSheet(null, zone.id) }, `🐾 ${this.t("cardNew")}`));
    }
    const tile = (c) =>
      h(
        "button",
        { type: "button", className: `card-tile${c.left_on ? " gone" : ""}`, onclick: () => this._openCard(c.id) },
        this._cardCover(c),
        h("span", {}, c.name),
      );
    return h(
      "div",
      { className: "animal-cards" },
      h("strong", {}, `🐾 ${this.t("cardsTitle")}`),
      !cards.length ? h("p", { className: "hint", style: "white-space:normal" }, this.t("cardsHint")) : null,
      h("div", { className: "card-tiles" }, [...present, ...(showGone ? gone : [])].map(tile), add),
      gone.length
        ? h(
            "button",
            { type: "button", className: "link", onclick: () => ((this._showGoneCards = { ...this._showGoneCards, [zone.id]: !showGone }), this._render()) },
            showGone ? this.t("cardsHideGone") : this.t("cardsShowGone", { count: gone.length }),
          )
        : null,
    );
  }

  /** ``fresh``: just created, its data may still be on the way (the page waits for it). */
  _openCard(id, fresh = false) {
    if (!this._animalCard(id) && !fresh) return;
    this._freshCard = fresh ? id : null;
    this._clearSelection();
    this._tab = "animal";
    this._card = id;
    this._showMessage("");
    this._render();
  }

  /** The page of a named animal: photo, what it is, Photo now / Care / Left, photos over the years, care. */
  _renderCard() {
    const c = this._animalCard(this._card);
    if (!c && this._freshCard === this._card) return [h("p", { className: "hint" }, "…")];
    if (!c) return this._setTab("diary") || [];
    const yard = this._zone(c.zone_id);
    const back = { card_id: c.id };
    const events = this._data.events.filter((e) => e.card_id === c.id && e.kind !== "photo").sort((a, b) => b.done_on.localeCompare(a.done_on));
    const arrival = events.find((e) => e.kind === "flock_in");
    const cares = events.filter((e) => !["flock_in", "flock_out"].includes(e.kind));
    const facts = [
      `${this._cardIcon(c)} ${this.t(`animal_${c.animal || "hens"}`)}`,
      c.breed,
      c.arrived_on ? this.t(arrival?.reason === "born" ? "cardBornOn" : "cardArrivedOn", { date: this._date(c.arrived_on) }) : null,
      c.arrived_on && !c.left_on ? this._cardAge(c.arrived_on) : null,
    ].filter(Boolean);
    return [
      h("button", { type: "button", className: "back", onclick: () => (yard ? this._selectZone(yard.id) : this._setTab("diary")) }, `‹ ${yard?.name || this.t("tabDiary")}`),
      h(
        "div",
        { className: `card-head${c.left_on ? " gone" : ""}` },
        this._cardCover(c, "card-cover big"),
        h(
          "div",
          {},
          h("h2", {}, c.name),
          h("p", { className: "sub", style: "white-space:normal" }, facts.join(" · ")),
          c.left_on ? h("p", { className: "sub" }, `${LEAVE_ICONS[c.leave_reason] || "↩"} ${this.t("cardLeftOn", { date: this._date(c.left_on) })}${c.leave_reason ? ` · ${this.t(`lr_${c.leave_reason}`)}` : ""}`) : null,
        ),
      ),
      h(
        "div",
        { className: "row", style: "flex-wrap:wrap" },
        h("button", { type: "button", className: "primary", onclick: () => this._openShot(null, c.id) }, `📸 ${this.t("shotNow")}`),
        h("button", { type: "button", onclick: () => this._openEvent({ kind: "animal_care", done_on: today(), zone_id: c.zone_id, card_id: c.id }, back) }, this.t("animalCare")),
        c.left_on ? null : h("button", { type: "button", onclick: () => this._leaveSheet(c) }, `↩ ${this.t("cardLeave")}`),
        h("button", { type: "button", onclick: () => this._cardSheet(c) }, `✏️ ${this.t("edit")}`),
      ),
      c.notes ? h("p", { className: "card-notes" }, c.notes) : null,
      h("div", { className: "seasons" }, this._photoHistoryBox(c.id)),
      cares.length
        ? h(
            "div",
            { className: "seasons" },
            h("h3", {}, this.t("cardCares")),
            cares.map((e) =>
              h("button", { type: "button", className: "link", style: "display:block;text-align:left;white-space:normal", onclick: () => this._openEvent(e, back) }, [this._date(e.done_on), this.t(`ev_${e.kind}`), e.product, e.notes].filter(Boolean).join(" · ")),
            ),
          )
        : null,
    ];
  }

  /** "2 years 3 months", "5 months", "12 days". */
  _cardAge(from) {
    const a = new Date(`${from}T12:00:00Z`);
    const b = new Date(`${today()}T12:00:00Z`);
    const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() - (b.getUTCDate() < a.getUTCDate() ? 1 : 0);
    if (months < 1) return this.t("cardAgeDays", { count: Math.max(0, Math.round((b - a) / 864e5)) });
    const years = Math.floor(months / 12);
    const rest = months % 12;
    if (!years) return this.t("cardAgeMonths", { count: rest });
    return rest ? this.t("cardAgeYearsMonths", { years, months: rest }) : this.t("cardAgeYears", { count: years });
  }

  /** New card or corrections: name, animal, breed, how it came (new only), day, notes. */
  _cardSheet(card, zoneId = null) {
    const c = card || { zone_id: zoneId, animal: this._lastAnimal?.(zoneId) || "hens", arrived_on: today() };
    const yards = this._data.zones.filter((z) => z.kind === "coop" || z.id === c.zone_id);
    const name = h("input", { value: c.name || "", required: true, placeholder: this.t("cardNamePlaceholder") });
    const animal = h("select", {}, Object.keys(ANIMALS).filter((a) => a !== "fish").map((a) => h("option", { value: a, selected: a === (c.animal || "hens") }, `${ANIMALS[a]} ${this.t(`animal_${a}`)}`)));
    const breed = h("input", { value: c.breed || "" });
    const yard = h("select", {}, yards.map((z) => h("option", { value: z.id, selected: z.id === c.zone_id }, z.name)));
    const arrival = card ? null : h("select", {}, ["here", "bought", "born"].map((a) => h("option", { value: a }, a === "here" ? this.t("cardHere") : this.t(`ar_${a}`))));
    const arrived = h("input", { type: "date", value: c.arrived_on || "", max: today() });
    const notes = h("textarea", { rows: 2, value: c.notes || "" });
    const hint = h("p", { className: "hint", style: "white-space:normal" });
    const showHint = () => (hint.textContent = arrival ? this.t(arrival.value === "here" ? "cardHereHint" : "cardArrivalHint") : "");
    arrival?.addEventListener("change", showHint);
    showHint();
    const save = async () => {
      if (!name.value.trim()) return name.focus();
      const data = {
        name: name.value.trim(),
        zone_id: yard.value,
        animal: animal.value,
        breed: breed.value.trim() || null,
        arrived_on: arrived.value || null,
        notes: notes.value.trim() || null,
        ...(arrival ? { arrival: arrival.value } : {}),
      };
      const result = await this._call(card ? "update_animal_card" : "add_animal_card", card ? { id: card.id, ...data } : data);
      if (!result) return;
      close();
      this._showMessage(`✓ ${this.t("saved", { name: data.name })}`);
      if (!card) this._openCard(result.id, true);
    };
    const remove = async () => {
      if (!confirm(this.t("cardDeleteConfirm", { name: card.name }))) return;
      if (!(await this._call("delete_animal_card", { id: card.id }))) return;
      close();
      this._selectZone(card.zone_id);
    };
    const close = this._sheet(
      `🐾 ${card ? card.name : this.t("cardNew")}`,
      h("label", {}, this.t("name"), name),
      h("div", { className: "row" }, h("label", {}, this.t("animal"), animal), h("label", {}, this.t("breed"), breed)),
      yards.length > 1 ? h("label", {}, this.t("cardYard"), yard) : null,
      arrival ? h("label", {}, this.t("cardArrival"), arrival) : null,
      hint,
      h("label", {}, this.t("cardArrived"), arrived),
      h("label", {}, this.t("notes"), notes),
      h(
        "div",
        { className: "row" },
        h("button", { type: "button", className: "primary", onclick: save }, this.t("save")),
        h("button", { type: "button", onclick: () => close() }, this.t("cancel")),
        card ? h("button", { type: "button", className: "danger", onclick: remove }, this.t("delete")) : null,
      ),
    );
  }

  /** The animal left: why and when (one less in the yard); the card stays with its photos. */
  _leaveSheet(card) {
    const reason = h("select", {}, Object.keys(LEAVE_ICONS).map((r) => h("option", { value: r }, `${LEAVE_ICONS[r]} ${this.t(`lr_${r}`)}`)));
    const day = h("input", { type: "date", value: today(), max: today() });
    const notes = h("textarea", { rows: 2 });
    const save = async () => {
      const result = await this._call("leave_animal_card", { id: card.id, reason: reason.value, done_on: day.value || null, notes: notes.value.trim() || null });
      if (!result) return;
      close();
      this._showMessage(`✓ ${this.t("cardLeftSaved", { name: card.name })}`);
      this._render();
    };
    const close = this._sheet(
      `↩ ${this.t("cardLeaveTitle", { name: card.name })}`,
      h("label", {}, this.t("reason"), reason),
      h("label", {}, this.t("cardLeftDay"), day),
      h("label", {}, this.t("notes"), notes),
      h("p", { className: "hint", style: "white-space:normal" }, this.t("cardLeaveHint")),
      h("div", { className: "row" }, h("button", { type: "button", className: "primary", onclick: save }, this.t("save")), h("button", { type: "button", onclick: () => close() }, this.t("cancel"))),
    );
  }
}

export { AnimalMethods };
