-- Contact details confirmed by the business on 30 December 2026.
UPDATE website_settings SET value = value || '{"phones":["024 193 4402","024 480 9511"],"whatsapp":"233244809511","address":"Kaneshie Zongo Junction Stretch, opposite St. Andrews Anglican Church, Abossey Okai, Accra, Ghana"}'::jsonb, updated_at = now() WHERE key = 'contact';
UPDATE delivery_zones SET instructions = replace(instructions, 'Kaneshie Zongo Stretch', 'Kaneshie Zongo Junction Stretch') WHERE kind = 'pickup';
