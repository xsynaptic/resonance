---
status: reference
---

# Resonance vocabulary

The glossary of terms this project uses. Names here are binding: use the term, and avoid the words listed under _Avoid_.

## Language

### Content

**Entry**: A single piece of authored content in a Collection. _Avoid_: document, record, node, item (reserved for Catalog Items).

**Collection**: A named set of Entries sharing one schema. A difference of length, tone, or subject is a Theme at most. _Avoid_: content type, post type, model.

**Draft**: An Entry withheld from the site: a complete piece awaiting Triage, not a stub. _Avoid_: unpublished, hidden, private.

**Mix**: A recorded DJ set published as an Entry, with a Tracklist and downloadable audio. The central noun of the project. _Avoid_: session, podcast, episode.

**Tracklist**: The ordered sequence of Tracks in a Mix, timestamped where known. _Avoid_: playlist, setlist.

**Track**: One piece of music in a Tracklist, carrying its own Credits. Never an Entry. The `track` key in player analytics is plazmoid's `trackId`, which names a Mix here. _Avoid_: song, tune, cut.

**Cue Sheet**: A downloadable index of a Mix's Tracklist that lets a player seek between Tracks. _Avoid_: chapters, markers, index.

**Release**: A published audio work by someone else (an album, EP, or compilation). The subject of a Review, never an Entry. _Avoid_: record, album, product.

**Review**: An Entry appraising one Release. The Review is the writing; the Release is its subject. _Avoid_: critique, writeup.

**Work**: The role a Mix or a Release plays wherever the site presents music rather than writing about it. A role, not a Collection. _Avoid_: release (for the pair), record, album, product.

**Post**: An Entry in the editorial stream: anything written that is not a Mix, Review, or Page, whatever its shape. _Avoid_: article, blog post, note.

**Page**: A standalone Entry outside the editorial stream, such as about or colophon. _Avoid_: static page.

**Theme**: What an Entry in the editorial stream is about, and the only vocabulary for it; shape is not a Theme. _Avoid_: tag, category, subject, topic, format.

**Graphic Design**: The Theme for visual work made rather than written about, such as cover art and layout. _Avoid_: album artwork, design, artwork, cover, sleeve.

**Selections**: A curated, ranked pick of Releases, Tracks, or Entries within a Post or Page. A field, never a vocabulary. _Avoid_: list, roundup.

**Charts**: The Theme for periodic rankings posted to forums and blogs, each a snapshot of its moment. Annual retrospectives are not Charts; they form a Series.

**Ephemera**: Printed material documented rather than authored, such as a flyer, postcard, or ticket. It differs from Graphic Design by provenance: someone else made it. _Avoid_: scans, memorabilia, artifacts.

**Featured Image**: The single image representing an Entry in listings, page headers, and social previews. _Avoid_: hero, cover, thumbnail.

**Series**: An ordered, hand-curated sequence of Entries that may span Collections: a reading order, not a classification. _Avoid_: collection, playlist, set.

### Listening

**Playlist**: A curated, ordered set of Mixes that replaces the Queue when played. Not an Entry. _Avoid_: station, channel, series, mixtape, queue.

**Queue**: The Mixes the player plays next, in order, which a visitor adds to and reorders. _Avoid_: playlist, up next, list.

**Listen**: One play of one Mix on this site in which at least 30 seconds of audio actually advanced, or all but the last second of a shorter Mix. **Listening time** is the sum of those seconds. _Avoid_: play (Mixcloud's and SoundCloud's unit), stream (the file server's byte count), view, hit.

**Library**: Every Mix with audio, in the shape the player queues, served to the player as one file. _Avoid_: catalogue, catalog (the Catalog is the listing projection), index, manifest.

**Stream Tags**: The title, artist, album and year embedded in a Mix's stream file. _Avoid_: mix tags, metadata.

### Waveform

**Peaks**: The full-resolution min, max and RMS of every 256 samples of one Mix, held with its Bands in one `.wavedata` file, range-requested a window at a time and drawn by the panel and the scope. _Avoid_: archive, Peak Archive, envelope, amplitude file, waveform (the drawing).

**Overview**: One Mix reduced to at most 400 buckets, inlined with it and drawn in the seek bar. _Avoid_: preview (the player's scrub preview), peaks, thumbnail.

**Bands**: The per-Frame levels of the low, mid and high bands of one Mix, stored in the same records as its Peaks and read for the tint of the panel and the scope. _Avoid_: spectrum (the live display), frequencies, colours.

**Frame**: One cell of Bands, 1,024 samples long. _Avoid_: cell, bucket, window.

### Vocabulary and reference

**Term**: An Entry that gathers other Entries and has its own Detail Page: an Artist, Label, Style, Region, Era, Theme, or Series. _Avoid_: taxonomy, category, keyword.

**Controlled Vocabulary**: A Term collection where nothing exists outside the list, so every reference must resolve: Styles, Regions, Eras, Themes. _Avoid_: taxonomy, enum, closed list.

**Open Vocabulary**: A Term collection naming an unbounded real world, most of it uncataloged: Artists and Labels. A reference is a name that links only when cataloged. _Avoid_: taxonomy, freeform, loose reference.

**Credit**: A single Artist or Label as named on an Entry or a Track. _Avoid_: ref, loose reference, freeform.

**Artist**: A person or act that made music, a Mix, or a visual work. _Avoid_: act, performer, musician, project.

**Project**: A musical act or side project an Artist belongs to. _Avoid_: using it for anything you made or oversaw.

**Label**: A record label that put out a Release or a Mix. A sub-label nests under its parent. _Avoid_: imprint, publisher.

**Style**: A genre of electronic music, modeled as a hierarchy. _Avoid_: genre, sound, tag.

**Region**: Where the music comes from, not where the writing was done. Hierarchical. _Avoid_: country, place, location, origin.

**Era**: The period the music belongs to (Mid 1990s, Early 2000s), not the Entry's publication date. Hierarchical. _Avoid_: period, decade, time, year.

**Term Index**: The map from a Term to every Catalog Item referencing it, descendants included. _Avoid_: taxonomy data, lookup; a page is never an index.

**Appearance**: A Term credited on a Track or a Selection rather than on the Entry itself: weaker evidence than authorship. _Avoid_: mention, reference.

### Projection

**Catalog**: Every user-facing Entry across Collections, reduced to one common shape for listing, sorting, and pagination. _Avoid_: index, registry, manifest.

**Catalog Item**: One Entry in the Catalog's shape. _Avoid_: card, row, record, entry.

Every page is one of two shapes:

**Detail Page**: The page for a single subject, including a Term's paginated listing. _Avoid_: single, permalink, archive.

**List Page**: A paginated listing of many Entries with no subject of its own. _Avoid_: archive, index, feed, stream.

### Comments

**Comment**: A visitor's response to an Entry, held for moderation and shown once approved. It may reply to another Comment on the same Thread. _Avoid_: reply (for one that answers nothing), response, feedback, review (a Collection).

**Thread**: The key a Comment attaches to, and the Comments gathered under it. The key is an opaque string the site mints, `<collection>/<entryId>` here, holding the slug the Entry had when the Comment was written, so a renamed Entry gathers its former Threads through `formerIds`. _Avoid_: conversation, discussion, post id, URI, page.

**Owner**: The site speaking in its own Thread (Basilisk here), WordPress's `bypostauthor`; set by moderation or an import, never by the form. _Avoid_: author (the commenter), admin, moderator.

### Provenance

**Triage**: The manual pass over Drafts deciding what publishes. _Avoid_: cleanup, review, curation.
