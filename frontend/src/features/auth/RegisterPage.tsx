import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { api } from '../../lib/api';
import {
  registerSchema,
  userSchema,
  forgotSchema,
  code,
  registrationChallengeSchema,
  registrationGrantSchema,
} from './contracts';
import { z } from 'zod';
import { AuthPanel, Field, FormError, Submit } from './FormParts';
import { termsVersion, acceptableUseVersion } from '../legal/versions';

function nextResendAt() {
  return Date.now() + 60_000;
}

type Registration = { email: string; challengeId: string; token: string };

export function RegisterPage() {
  const [flow, setFlow] = useState<Registration>({
    email: '',
    challengeId: '',
    token: '',
  });
  const heading = useRef<HTMLDivElement>(null);
  useEffect(() => {
    heading.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [flow.challengeId, flow.token]);
  return (
    <div ref={heading}>
      {flow.token ? (
        <RegistrationDetails
          email={flow.email}
          token={flow.token}
          restart={() => setFlow({ email: '', challengeId: '', token: '' })}
        />
      ) : (
        <RegistrationVerification
          key={flow.challengeId ? 'verify' : 'email'}
          flow={flow}
          update={setFlow}
        />
      )}
    </div>
  );
}

const codeSchema = z.object({ code });
function RegistrationVerification({
  flow,
  update,
}: {
  flow: Registration;
  update: (value: Registration) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(() =>
    flow.challengeId ? nextResendAt() : 0,
  );
  const [remaining, setRemaining] = useState(() => (flow.challengeId ? 60 : 0));
  const emailForm = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: flow.email },
  });
  const codeForm = useForm<z.infer<typeof codeSchema>>({
    resolver: zodResolver(codeSchema),
  });
  useEffect(() => {
    const timer = window.setInterval(
      () =>
        setRemaining(Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [resendAt]);
  async function send(email: string) {
    setBusy(true);
    setError('');
    try {
      const result = await api(
        '/auth/registration-code',
        registrationChallengeSchema,
        { body: { email } },
      );
      update({ email, challengeId: result.challenge_id, token: '' });
      codeForm.reset();
      setResendAt(nextResendAt());
      setRemaining(60);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  async function verify(values: z.infer<typeof codeSchema>) {
    setBusy(true);
    setError('');
    try {
      const result = await api(
        '/auth/verify-registration-code',
        registrationGrantSchema,
        {
          body: {
            email: flow.email,
            challenge_id: flow.challengeId,
            code: values.code,
          },
        },
      );
      update({ ...flow, token: result.registration_token });
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <AuthPanel
      path="verify_email"
      index={
        flow.challengeId
          ? '02 / GET STARTED / 2 OF 3'
          : '02 / GET STARTED / 1 OF 3'
      }
      title={flow.challengeId ? 'Check your inbox.' : 'Start with your email.'}
      description={
        flow.challengeId
          ? `We sent a six-digit code to ${flow.email}.`
          : 'Verify your email, then make this little corner yours.'
      }
    >
      {flow.challengeId ? (
        <>
          <form
            noValidate
            onSubmit={codeForm.handleSubmit(verify)}
            aria-busy={busy}
          >
            <Field
              label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              registration={codeForm.register('code')}
              error={codeForm.formState.errors.code?.message}
              hint="Expires in 10 minutes. Check your spam folder, too."
            />
            <FormError message={error} />
            <Submit busy={busy}>Verify email</Submit>
          </form>
          <div className="resend-row">
            <span>Nothing in your inbox?</span>
            <button
              type="button"
              className="text-button"
              disabled={busy || remaining > 0}
              onClick={() => {
                void send(flow.email);
              }}
            >
              {remaining > 0 ? `Resend in ${remaining}s` : 'Send a new code'}
            </button>
          </div>
          <button
            type="button"
            className="text-button"
            disabled={busy}
            onClick={() => update({ email: '', challengeId: '', token: '' })}
          >
            Use a different email
          </button>
        </>
      ) : (
        <form
          noValidate
          onSubmit={emailForm.handleSubmit((values) => send(values.email))}
          aria-busy={busy}
        >
          <Field
            label="Email address"
            type="email"
            autoComplete="email"
            maxLength={320}
            registration={emailForm.register('email')}
            error={emailForm.formState.errors.email?.message}
          />
          <FormError message={error} />
          <Submit busy={busy}>Send verification code</Submit>
        </form>
      )}
      <p className="form-footnote">
        Keep this tab open. Reloading starts registration again.
      </p>
      <p className="auth-switch">
        Already registered? <Link to="/login">Sign in</Link>
      </p>
    </AuthPanel>
  );
}

function RegistrationDetails({
  email,
  token,
  restart,
}: {
  email: string;
  token: string;
  restart: () => void;
}) {
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof registerSchema>>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email },
  });
  async function submit(values: z.infer<typeof registerSchema>) {
    try {
      await api('/auth/register', userSchema, {
        body: {
          registration_token: token,
          username: values.username,
          email: values.email,
          password: values.password,
          terms_accepted: values.termsAccepted,
          terms_version: termsVersion,
          acceptable_use_version: acceptableUseVersion,
        },
      });
      navigate('/login', {
        replace: true,
        state: { registered: true, email: values.email },
      });
    } catch (error) {
      setError('root', {
        message: error instanceof Error ? error.message : 'Please try again.',
      });
    }
  }
  return (
    <AuthPanel
      path="new_user"
      index="02 / GET STARTED / 3 OF 3"
      title="Make yourself at home."
      description="Email verified. Choose your details to finish registration."
    >
      <form noValidate onSubmit={handleSubmit(submit)} aria-busy={isSubmitting}>
        <Field
          label="Username"
          autoComplete="username"
          placeholder="Your little alias"
          maxLength={50}
          registration={register('username')}
          error={errors.username?.message}
          hint="3–50 characters. Make it yours."
        />
        <Field
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="you@somewhere.com"
          maxLength={320}
          readOnly
          registration={register('email')}
          error={errors.email?.message}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          maxLength={128}
          registration={register('password')}
          error={errors.password?.message}
          hint="8–128 characters."
        />
        <Field
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="One more time"
          maxLength={128}
          registration={register('confirm')}
          error={errors.confirm?.message}
        />
        <div className="registration-age">
          <input
            id="terms-accepted"
            type="checkbox"
            required
            {...register('termsAccepted')}
            aria-invalid={Boolean(errors.termsAccepted)}
            aria-describedby={
              errors.termsAccepted
                ? 'eligibility-hint terms-error'
                : 'eligibility-hint'
            }
          />
          <label htmlFor="terms-accepted">
            I agree to the{' '}
            <Link to="/legal/terms" target="_blank" rel="noreferrer">
              Terms of service
            </Link>{' '}
            and{' '}
            <Link to="/legal/acceptable-use" target="_blank" rel="noreferrer">
              Acceptable use policy
            </Link>
            .
          </label>
        </div>
        {errors.termsAccepted && (
          <p id="terms-error" className="field-error">
            {errors.termsAccepted.message}
          </p>
        )}
        <p id="eligibility-hint" className="field-hint">
          You must be at least 13 to use Donee. Higher local age requirements
          and any required parental or guardian authorization still apply.
        </p>
        <p className="field-hint">
          Read our{' '}
          <Link to="/legal/privacy" target="_blank" rel="noreferrer">
            Privacy policy
          </Link>{' '}
          and{' '}
          <Link to="/legal/storage" target="_blank" rel="noreferrer">
            Browser storage notice
          </Link>{' '}
          to understand how your information is handled. Legal links open in a
          new tab. Agreement to the Terms is not consent to optional tracking.
        </p>
        <FormError message={errors.root?.message} />
        <Submit busy={isSubmitting}>Make it mine</Submit>
      </form>
      <button
        type="button"
        className="text-button"
        disabled={isSubmitting}
        onClick={restart}
      >
        Start registration again
      </button>
      <p className="auth-switch">
        Already have a little corner?{' '}
        <Link to="/login">
          Sign in <span aria-hidden="true">↗</span>
        </Link>
      </p>
    </AuthPanel>
  );
}
