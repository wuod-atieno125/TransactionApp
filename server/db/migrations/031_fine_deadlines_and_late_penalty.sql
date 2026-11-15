BEGIN;

CREATE OR REPLACE FUNCTION public.validate_fine_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_assessed_amount NUMERIC(14,2);
    v_effective_amount NUMERIC(14,2);
    v_paid_amount NUMERIC(14,2);
    v_fine_member UUID;
    v_due_date DATE;
    v_fine_status VARCHAR(20);
BEGIN
    SELECT assessed_amount, member_id, due_date, status
    INTO v_assessed_amount, v_fine_member, v_due_date, v_fine_status
    FROM public.fines
    WHERE id = NEW.fine_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Fine record does not exist';
    END IF;

    IF NEW.member_id <> v_fine_member THEN
        RAISE EXCEPTION 'Payment member does not match fine member';
    END IF;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_paid_amount
    FROM public.fine_payments
    WHERE fine_id = NEW.fine_id;

    v_effective_amount := CASE
        WHEN v_due_date < CURRENT_DATE AND v_fine_status <> 'paid'
            THEN ROUND(v_assessed_amount * 1.5, 2)
        ELSE v_assessed_amount
    END;

    IF v_paid_amount + NEW.amount > v_effective_amount THEN
        RAISE EXCEPTION 'Payment exceeds outstanding fine balance';
    END IF;

    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_fine_payment_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_assessed_amount NUMERIC(14,2);
    v_effective_amount NUMERIC(14,2);
    v_paid_amount NUMERIC(14,2);
    v_due_date DATE;
    v_fine_status VARCHAR(20);
BEGIN
    SELECT assessed_amount, due_date, status
    INTO v_assessed_amount, v_due_date, v_fine_status
    FROM public.fines
    WHERE id = NEW.fine_id;

    SELECT COALESCE(SUM(amount), 0)
    INTO v_paid_amount
    FROM public.fine_payments
    WHERE fine_id = NEW.fine_id;

    v_effective_amount := CASE
        WHEN v_due_date < CURRENT_DATE AND v_fine_status <> 'paid'
            THEN ROUND(v_assessed_amount * 1.5, 2)
        ELSE v_assessed_amount
    END;

    UPDATE public.fines
    SET status = CASE
            WHEN v_paid_amount >= v_effective_amount THEN 'paid'
            WHEN v_paid_amount > 0 THEN 'partially_paid'
            ELSE 'unpaid'
        END,
        updated_at = NOW()
    WHERE id = NEW.fine_id;

    RETURN NEW;
END;
$$;

COMMIT;
