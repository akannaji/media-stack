import { Router } from 'express';

export const webhookRouter = Router();

// In-memory queue — frontend polls and clears
const events = [];
const MAX_EVENTS = 20;

webhookRouter.post('/', (req, res) => {
  const body = req.body;

  // Radarr and Sonarr both send eventType
  const eventType = body.eventType;

  const handled = ['Download', 'MovieFileImport', 'Grab'];
  if (handled.includes(eventType)) {
    const event = {
      id:        Date.now(),
      eventType,
      title:     body.movie?.title || body.series?.title || 'Unknown',
      year:      body.movie?.year  || body.series?.year  || null,
      type:      body.movie ? 'movie' : 'tv',
      quality:   body.release?.quality?.quality?.name || body.movieFile?.quality?.quality?.name || body.episodeFile?.quality?.quality?.name || null,
      timestamp: new Date().toISOString(),
    };
    events.unshift(event);
    if (events.length > MAX_EVENTS) events.length = MAX_EVENTS;
  }

  res.json({ ok: true });
});

// Frontend polls this to get pending notifications
webhookRouter.get('/', (req, res) => {
  res.json(events);
});

// Frontend calls this to clear after displaying
webhookRouter.delete('/:id', (req, res) => {
  const idx = events.findIndex(e => e.id === Number(req.params.id));
  if (idx !== -1) events.splice(idx, 1);
  res.json({ ok: true });
});
