import { sql } from "drizzle-orm";
import type { getDb } from "@/db";

let installation:Promise<void>|undefined;
export function ensurePokerSchema(db:ReturnType<typeof getDb>){
  return installation??=install(db).catch(e=>{installation=undefined;throw e;});
}

// A wallet is global to a Siqord user. The trigger runs in the table write's
// transaction, including expiry cleanup, cascading deletes and Neon HTTP writes.
async function install(db:ReturnType<typeof getDb>){
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS poker_profiles (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      balance BIGINT NOT NULL DEFAULT 10000,
      reserved BIGINT NOT NULL DEFAULT 0,
      hands INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      biggest_win BIGINT NOT NULL DEFAULT 0,
      refill_at TIMESTAMPTZ,
      history JSONB NOT NULL DEFAULT '[]'::jsonb,
      CHECK (balance >= reserved AND reserved >= 0)
    )
  `);
  await db.execute(sql`ALTER TABLE poker_profiles
    ADD COLUMN IF NOT EXISTS coins BIGINT NOT NULL DEFAULT 0 CHECK (coins >= 0),
    ADD COLUMN IF NOT EXISTS earned BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS exchange_no INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transactions JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS refill_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS history JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`
    CREATE OR REPLACE FUNCTION sync_master_poker() RETURNS trigger LANGUAGE plpgsql AS $body$
    DECLARE
      prev JSONB;
      curr JSONB;
      finished BOOLEAN;
      seat RECORD;
      held BIGINT;
      delta BIGINT;
      played INTEGER;
    BEGIN
      IF TG_OP <> 'INSERT' THEN prev := OLD.state; END IF;
      IF TG_OP <> 'DELETE' THEN curr := NEW.state; END IF;
      IF coalesce(NEW.game_id,OLD.game_id)<>'siqpoker' OR coalesce(curr,prev)->>'mode' IS DISTINCT FROM 'master' THEN RETURN NULL; END IF;
      -- Short stacks can go all-in on the blinds. Such a hand can settle
      -- in the same write that deals it, without a stored playing phase.
      finished := curr->>'phase' = 'result' AND
        (prev->>'phase' = 'playing' OR curr->'hand' IS DISTINCT FROM prev->'hand');
      -- Lock wallets in stable order across concurrent tables. Never use a
      -- client-supplied balance. Only compare the old and new server states.
      FOR seat IN
        SELECT coalesce(a->>'id',b->>'id')::UUID AS uid, a AS before, b AS after
        FROM jsonb_array_elements(prev->'seats') a
        FULL JOIN jsonb_array_elements(curr->'seats') b ON a->>'id'=b->>'id'
        ORDER BY 1
      LOOP
        -- Hold the starting stack for a live hand. On departure only the
        -- chips committed to the pot stay locked until the hand resolves.
        held := (CASE WHEN NOT (seat.after->>'left')::BOOLEAN THEN (seat.after->>'stack')::BIGINT ELSE 0 END)
          + (CASE WHEN curr->>'phase'='playing' THEN (seat.after->>'paid')::BIGINT ELSE 0 END)
          - (CASE WHEN NOT (seat.before->>'left')::BOOLEAN THEN (seat.before->>'stack')::BIGINT ELSE 0 END)
          - (CASE WHEN prev->>'phase'='playing' THEN (seat.before->>'paid')::BIGINT ELSE 0 END);
        played := CASE WHEN finished AND jsonb_array_length(seat.after->'cards')>0 THEN 1 ELSE 0 END;
        delta := CASE WHEN played=1 THEN (seat.after->>'won')::BIGINT
              + (seat.after->>'refund')::BIGINT - (seat.after->>'paid')::BIGINT ELSE 0 END;
        IF held=0 AND played=0 THEN CONTINUE; END IF;
        IF seat.before IS NULL THEN
          INSERT INTO poker_profiles(user_id) VALUES(seat.uid) ON CONFLICT DO NOTHING;
        END IF;
        -- Only the minimum buy-in can use a daily top-up. An existing stack,
        -- including money in another server's pot, disqualifies the account.
        IF held=500 AND played=0 AND curr->>'buyIn'='500' THEN
          UPDATE poker_profiles SET balance=500, refill_at=now()
          WHERE user_id=seat.uid AND balance<500 AND reserved=0
            AND (refill_at IS NULL OR refill_at<=now()-interval '24 hours');
        END IF;
        UPDATE poker_profiles SET balance=balance+delta, reserved=reserved+held,
          hands=hands+played, wins=wins+CASE WHEN delta>0 THEN 1 ELSE 0 END,
          history=CASE WHEN played=1 THEN
            (jsonb_build_array(jsonb_build_object('at',now(),'amount',delta,'balance',balance+delta)) || history) - 10
            ELSE history END,
          biggest_win=greatest(biggest_win,delta)
        WHERE user_id=seat.uid AND balance+delta>=reserved+held;
        IF NOT FOUND AND EXISTS(SELECT 1 FROM users WHERE id=seat.uid) THEN
          RAISE EXCEPTION 'poker_insufficient_chips';
        END IF;
      END LOOP;
      RETURN NULL;
    END $body$
  `);
  await db.execute(sql`
    CREATE OR REPLACE FUNCTION sync_game_rewards() RETURNS trigger LANGUAGE plpgsql AS $body$
    DECLARE
      s JSONB := NEW.state;
      phase TEXT := s->>'phase';
      prior TEXT := OLD.state->>'phase';
      poker_finished BOOLEAN := NEW.game_id='siqpoker' AND phase='result' AND
        (prior='playing' OR s->'hand' IS DISTINCT FROM OLD.state->'hand');
      people JSONB := coalesce(s->'seats',s->'players');
      gift JSONB := s->'gifts'->-1;
      sender UUID;
      recipient UUID;
      amount INTEGER;
      prize CONSTANT INTEGER := 100;
      prizes JSONB := '{}';
      person RECORD;
    BEGIN
      -- Only the game engine can append an event. A table revision and the
      -- two wallet entries commit together, including on concurrent servers.
      IF NEW.game_id='siqpoker' AND gift IS NOT NULL
        AND gift->'seq' IS DISTINCT FROM OLD.state->'gifts'->-1->'seq' THEN
        sender := (gift->>'from')::uuid;
        recipient := (gift->>'to')::uuid;
        amount := (gift->>'amount')::int;
        IF sender=recipient OR amount NOT IN (10,50,100,500) THEN RAISE EXCEPTION 'invalid gift'; END IF;
        INSERT INTO poker_profiles(user_id) SELECT id FROM users
          WHERE id IN (sender,recipient) ORDER BY id ON CONFLICT DO NOTHING;
        PERFORM user_id FROM poker_profiles WHERE user_id IN (sender,recipient) ORDER BY user_id FOR UPDATE;
        UPDATE poker_profiles SET balance=balance-amount,
          transactions=(jsonb_build_array(jsonb_build_object('kind','gift','at',now(),'amount',-amount,
            'name',(SELECT p->>'name' FROM jsonb_array_elements(people) p WHERE p->>'id'=recipient::text AND p->>'left'='false'))) || transactions) - 20
          WHERE user_id=sender AND balance-reserved>=amount;
        IF NOT FOUND THEN RAISE EXCEPTION 'poker_insufficient_chips'; END IF;
        UPDATE poker_profiles SET balance=balance+amount,
          transactions=(jsonb_build_array(jsonb_build_object('kind','gift','at',now(),'amount',amount,
            'name',(SELECT p->>'name' FROM jsonb_array_elements(people) p WHERE p->>'id'=sender::text AND p->>'left'='false'))) || transactions) - 20
          WHERE user_id=recipient;
        IF NOT FOUND THEN RAISE EXCEPTION 'poker_insufficient_chips'; END IF;
      END IF;

      IF phase IS NOT DISTINCT FROM prior AND NOT poker_finished THEN RETURN NEW; END IF;
      IF s ? 'prizes' THEN NEW.state := s - 'prizes'; END IF;
      -- Only a first transition into the result is eligible. Rematch votes,
      -- subsequent ready events and repeated polling cannot pay again.
      IF poker_finished THEN
        IF s->>'mode'='master' THEN
          -- Acquire the same set in the same order as the settlement trigger.
          PERFORM user_id FROM poker_profiles WHERE user_id IN
            (SELECT (p->>'id')::uuid FROM jsonb_array_elements(people) p) ORDER BY user_id FOR UPDATE;
        END IF;
      ELSIF (phase='finished' AND (
        (NEW.game_id='siqammon' AND prior='playing' AND s->'board'->'off'->>(s->>'turn')::int='15')
        OR (NEW.game_id='siqhokm' AND prior='collect')
        OR (NEW.game_id='monopoly' AND prior='playing')
      )) IS NOT TRUE THEN RETURN NEW;
      END IF;
      FOR person IN
        SELECT u.id, p, n-1 AS idx FROM jsonb_array_elements(people) WITH ORDINALITY AS seats(p,n)
        JOIN users u ON u.id=CASE WHEN p->>'isBot' IS DISTINCT FROM 'true' THEN (p->>'id')::uuid END
        -- A departed all-in player can still win a pot at showdown.
        WHERE p->>'isBot' IS DISTINCT FROM 'true' AND (p->>'left' IS DISTINCT FROM 'true' OR poker_finished)
        ORDER BY u.id
      LOOP
        IF (CASE NEW.game_id
          WHEN 'siqpoker' THEN
            (person.p->>'won')::bigint+(person.p->>'refund')::bigint>(person.p->>'paid')::bigint
          WHEN 'siqammon' THEN person.idx=(s->>'turn')::int
          WHEN 'siqhokm' THEN (s->'scores'->>(person.idx%2)::int)::int>=7
          WHEN 'monopoly' THEN person.id::text=s->>'winnerId'
          ELSE false END) THEN
          INSERT INTO poker_profiles(user_id,coins,earned,transactions) VALUES(person.id,prize,prize,
            jsonb_build_array(jsonb_build_object('kind','win','at',now(),'amount',prize,'game',NEW.game_id)))
          ON CONFLICT(user_id) DO UPDATE SET coins=poker_profiles.coins+prize, earned=poker_profiles.earned+prize,
            transactions=(excluded.transactions || poker_profiles.transactions) - 20;
          prizes := prizes || jsonb_build_object(person.id::text,prize);
        END IF;
      END LOOP;
      NEW.state := NEW.state || jsonb_build_object('prizes',prizes);
      RETURN NEW;
    END $body$
  `);
  await db.execute(sql`
    DO $install$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='game_rewards'
          AND tgrelid='channel_games'::regclass) THEN
        CREATE TRIGGER game_rewards BEFORE UPDATE OF state ON channel_games
          FOR EACH ROW EXECUTE FUNCTION sync_game_rewards();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname='master_poker_wallet'
          AND tgrelid='channel_games'::regclass) THEN
        CREATE TRIGGER master_poker_wallet AFTER INSERT OR UPDATE OF state OR DELETE ON channel_games
          FOR EACH ROW EXECUTE FUNCTION sync_master_poker();
      END IF;
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $install$
  `);
}
