import { useMutation, useQuery } from '@tanstack/react-query';
import {
  hostedAppAnswerResultSchema,
  hostedAppRequestViewSchema,
  type HostedAppAnswer,
} from '@spark-outpost/contracts';
import { ApiError } from '../api/client.ts';
import { useFirstContent } from '../app/first-content.ts';
import { LOCAL_CONNECTION } from '../places/place-connection.ts';
import { signInPathFor } from './hosted-api.ts';
import './hosted.css';

const { request } = LOCAL_CONNECTION;

const requestPath = (id: string) => `/hosted/app/requests/${id}`;

function Ended({ title, line }: { title: string; line: string }) {
  return (
    <main className="hosted-out" aria-labelledby="app-connect-title">
      <h1 id="app-connect-title">{title}</h1>
      <p>{line}</p>
    </main>
  );
}

export function AppConnectPage({ requestId }: { requestId: string }) {
  useFirstContent(true);
  const pending = useQuery({
    queryKey: ['hosted', 'app-request', requestId],
    queryFn: () => request(hostedAppRequestViewSchema, requestPath(requestId)),
    retry: false,
    refetchInterval: false,
  });
  const reply = useMutation({
    mutationFn: (body: HostedAppAnswer) =>
      request(hostedAppAnswerResultSchema, requestPath(requestId), {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: ({ redirect }) => window.location.assign(redirect),
  });

  if (reply.isSuccess) {
    return reply.variables.answer === 'allow' ? (
      <Ended title="Connected" line="Go back to Spark Outpost. You can close this tab." />
    ) : (
      <Ended title="Cancelled" line="Spark Outpost was not given access. You can close this tab." />
    );
  }
  if (pending.isError && pending.error instanceof ApiError && pending.error.status === 401) {
    return (
      <main className="hosted-out" aria-labelledby="app-connect-title">
        <h1 id="app-connect-title">Sign in to continue</h1>
        <p>Sign in, and this page comes back to finish connecting Spark Outpost.</p>
        <a className="btn primary" href={signInPathFor(window.location.pathname)}>
          Sign in
        </a>
      </main>
    );
  }
  if (pending.isError && pending.error instanceof ApiError && pending.error.status === 404) {
    return <Ended title="This request has ended" line={pending.error.message} />;
  }
  if (pending.isError) {
    return (
      <main className="hosted-out" aria-labelledby="app-connect-title">
        <h1 id="app-connect-title">Couldn’t load this request</h1>
        <p>Try again. The request stays open until it expires.</p>
        <button
          type="button"
          className="btn primary"
          disabled={pending.isFetching}
          onClick={() => void pending.refetch()}
        >
          Try again
        </button>
      </main>
    );
  }
  if (!pending.data) {
    return <main className="hosted-out" aria-busy="true" aria-label="Loading" />;
  }
  const { device, sparkName, email, account } = pending.data;
  return (
    <main className="hosted-out" aria-labelledby="app-connect-title">
      <h1 id="app-connect-title">
        Let Spark Outpost on {device} use your account on {sparkName}?
      </h1>
      <p>
        {email ? `It will act as ${email}` : 'It will act as you'}: start chats, send messages, stop
        runs and answer cards. You can sign it out from the app at any time.
      </p>
      <p>Only allow this if you just chose Connect in Spark Outpost on this computer.</p>
      <div className="hosted-connect-buttons">
        <button
          type="button"
          className="btn line"
          disabled={reply.isPending}
          onClick={() => reply.mutate({ answer: 'cancel', account })}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={reply.isPending}
          onClick={() => reply.mutate({ answer: 'allow', account })}
        >
          Allow
        </button>
      </div>
      {reply.isError && (
        <p className="hosted-error" role="alert">
          {reply.error.message}
        </p>
      )}
      {reply.error instanceof ApiError && reply.error.status === 409 && (
        <button type="button" className="btn line" onClick={() => window.location.reload()}>
          Reload
        </button>
      )}
    </main>
  );
}
