-- Delivery zones start with no fee. The shop owner sets every charge in Admin > Settings > Delivery.
INSERT INTO delivery_zones (name, kind, regions, fee_pesewas, eta, instructions, sort_order) VALUES
 ('Pick up at Kayibue Herbal and Alternative Hospital', 'pickup', '{}', 0, '', 'Kaneshie Zongo Stretch, opposite St. Andrews Anglican Church, Abossey Okai, Accra. Please wait for our call before you come.', 1),
 ('Greater Accra delivery', 'delivery', ARRAY['Greater Accra'], NULL, '', '', 2),
 ('Delivery to other regions', 'delivery', ARRAY['Ahafo','Ashanti','Bono','Bono East','Central','Eastern','North East','Northern','Oti','Savannah','Upper East','Upper West','Volta','Western','Western North'], NULL, '', '', 3);

INSERT INTO website_settings (key, value, is_public) VALUES
 ('contact', '{"businessName":"KEDI Healthcare Ghana","affiliate":"Kayibue Herbal and Alternative Hospital","address":"Kaneshie Zongo Stretch, opposite St. Andrews Anglican Church, Abossey Okai, Accra, Ghana","phones":["024 480 9511","024 607 8507","059 895 3502"],"whatsapp":"233244809511","email":"kayibuehospital@gmail.com","openingHours":""}', true),
 ('announcement', '{"enabled":true,"text":"Order online or on WhatsApp. Delivery across Ghana.","link":""}', true),
 ('banners', '[]', true),
 ('about', '{}', true),
 ('faq', '[]', true),
 ('payment_methods', '{"paystack":true,"hubtel":false,"whatsapp":true,"momo":false,"bank_transfer":false,"cod":false}', false),
 ('payment_instructions', '{"momo":"","bank_transfer":""}', false),
 ('orders', '{"onlineHoldMinutes":60,"manualHoldHours":48,"notifyEmails":[]}', false);
