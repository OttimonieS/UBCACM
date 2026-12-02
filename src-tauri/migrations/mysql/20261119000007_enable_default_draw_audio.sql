-- Enable stage draw audio by default now that the SoundEngine DSP synthesizer is active.
-- Updates only untouched default rows where sound_enabled was seeded as 0.

UPDATE draw_settings
SET sound_enabled = 1
WHERE id = 'default'
  AND sound_enabled = 0;
