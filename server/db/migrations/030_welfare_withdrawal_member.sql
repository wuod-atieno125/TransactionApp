BEGIN;

ALTER TABLE public.welfare_withdrawal_requests
    ADD COLUMN IF NOT EXISTS affected_member_id UUID
        REFERENCES public.users(id) ON DELETE RESTRICT;

COMMIT;
