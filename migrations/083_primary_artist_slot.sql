-- Сохраняем идентификатор даже при удалении слота. Переносить его автоплатёж
-- на другого артиста без согласования нельзя. Старые кабинеты проверяются при оплате.
ALTER TABLE cabinet_users ADD COLUMN IF NOT EXISTS primary_artist_slot_id TEXT;
