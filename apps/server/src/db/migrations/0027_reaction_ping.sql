-- A reaction Pings the author of the Thread or Thread Response it's on and, for a Thread
-- Response, whoever started the Thread too (#208, product.md › Who gets a Ping). A redefinition of 0025's function that adds one branch; the signature,
-- grants and pinned search_path carry over, and posts, edits and Mentions work as before.
--
-- When the target isn't a post the actor wrote or edited in this transaction, the function
-- looks for a reaction the actor added to it in this transaction, and Pings only those
-- authors, once each: never the actor, a System thread's author (it has none), or someone
-- who is Deactivated or can no longer read the Thread.
CREATE OR REPLACE FUNCTION public.fan_out_pings(target_thread_id uuid, target_response_id uuid DEFAULT NULL)
  RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
  AS $$
  DECLARE
    actor uuid := public.current_staff_id();
    target_channel uuid;
    is_new boolean;
    target_public boolean;
    bumped integer;
    target_author uuid;
    thread_author uuid;
  BEGIN
    IF actor IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.staff_member WHERE id = actor AND deactivated_at IS NULL
    ) THEN
      RETURN 0;
    END IF;

    -- One fan-out per Thread at a time. Two people reacting to each other would otherwise
    -- each hold their own Ping (cleared by reacting) and wait for the other's: a deadlock.
    -- So callers fan out first, then Acknowledge the actor's own Ping.
    PERFORM pg_advisory_xact_lock(hashtext('ping.fan_out'), hashtext(target_thread_id::text));

    IF target_response_id IS NULL THEN
      SELECT t.channel_id, t.created_at = now() INTO target_channel, is_new
        FROM public.thread t
       WHERE t.id = target_thread_id
         AND (
           (t.author_id = actor AND t.created_at = now())
           OR (t.edited_by = actor AND t.edited_at = now())
         );
    ELSE
      SELECT r.channel_id, r.created_at = now() INTO target_channel, is_new
        FROM public.thread_response r
       WHERE r.id = target_response_id AND r.thread_id = target_thread_id
         AND r.deleted_at IS NULL
         AND (
           (r.author_id = actor AND r.created_at = now())
           OR (r.edited_by = actor AND r.edited_at = now())
         );
    END IF;

    IF target_channel IS NULL THEN
      -- Not the actor's new post or edit, so perhaps a reaction they just added.
      IF target_response_id IS NULL THEN
        SELECT t.channel_id, t.author_id INTO target_channel, target_author
          FROM public.thread t
         WHERE t.id = target_thread_id
           AND EXISTS (
             SELECT 1 FROM public.reaction x
              WHERE x.thread_id = t.id AND x.staff_id = actor AND x.created_at = now()
           );
      ELSE
        SELECT r.channel_id, r.author_id, t.author_id
          INTO target_channel, target_author, thread_author
          FROM public.thread_response r
          JOIN public.thread t ON t.id = r.thread_id
         WHERE r.id = target_response_id AND r.thread_id = target_thread_id
           AND r.deleted_at IS NULL
           AND EXISTS (
             SELECT 1 FROM public.reaction x
              WHERE x.thread_response_id = r.id AND x.staff_id = actor AND x.created_at = now()
           );
      END IF;

      -- A null author (no reaction either, or a System thread) matches no one.
      INSERT INTO public.ping (staff_id, thread_id, channel_id)
        SELECT s.id, target_thread_id, target_channel
          FROM public.staff_member s
          JOIN public.channel c ON c.id = target_channel
         WHERE s.id IN (target_author, thread_author)
           AND s.id <> actor
           AND s.joined_at IS NOT NULL
           AND s.deactivated_at IS NULL
           -- Reacting takes membership, even in a Public channel.
           AND EXISTS (
             SELECT 1 FROM public.channel_member m
              WHERE m.channel_id = c.id AND m.staff_id = actor
           )
           AND (
             c.visibility = 'public'
             OR EXISTS (
               SELECT 1 FROM public.channel_member m
                WHERE m.channel_id = c.id AND m.staff_id = s.id
             )
           )
        ON CONFLICT (staff_id, thread_id) DO UPDATE
          SET count = public.ping.count + 1, last_at = now();
      GET DIAGNOSTICS bumped = ROW_COUNT;
      RETURN bumped;
    END IF;

    SELECT c.visibility = 'public' INTO target_public
      FROM public.channel c WHERE c.id = target_channel;
    IF NOT EXISTS (
      SELECT 1 FROM public.channel_member m
       WHERE m.channel_id = target_channel AND m.staff_id = actor
    ) AND (is_new OR NOT target_public) THEN
      RETURN 0;
    END IF;

    INSERT INTO public.ping (staff_id, thread_id, channel_id)
      SELECT recipient.staff_id, target_thread_id, target_channel
        FROM (
          -- New posts: every Channel member.
          SELECT m.staff_id
            FROM public.channel_member m
           WHERE is_new
             AND m.channel_id = target_channel
          UNION
          -- New Thread Responses: whoever Saved the Thread and can still read it.
          SELECT st.staff_id
            FROM public.saved_thread st
           WHERE is_new
             AND target_response_id IS NOT NULL
             AND st.thread_id = target_thread_id
             AND (
               target_public
               OR EXISTS (
                 SELECT 1 FROM public.channel_member m
                  WHERE m.channel_id = target_channel AND m.staff_id = st.staff_id
               )
             )
          UNION
          -- New posts and edits: the newly Mentioned.
          SELECT n.staff_id
            FROM public.mention n
           WHERE (
               (target_response_id IS NULL AND n.thread_id = target_thread_id)
               OR n.thread_response_id = target_response_id
             )
             AND n.created_at = now()
             AND (
               target_public
               OR EXISTS (
                 SELECT 1 FROM public.channel_member m
                  WHERE m.channel_id = target_channel AND m.staff_id = n.staff_id
               )
             )
        ) recipient
        JOIN public.staff_member s ON s.id = recipient.staff_id
       WHERE recipient.staff_id <> actor
         AND s.joined_at IS NOT NULL
         AND s.deactivated_at IS NULL
      ON CONFLICT (staff_id, thread_id) DO UPDATE
        SET count = public.ping.count + 1, last_at = now();
    GET DIAGNOSTICS bumped = ROW_COUNT;
    RETURN bumped;
  END
  $$;
