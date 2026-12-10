export const metadata = { title: "Offline" };
export const dynamic = "force-static";

export default function Offline() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-bold">You are offline</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Attendance needs a connection so it is saved to the register immediately. Any absentees you had already tapped are kept on this device — reopen
          the class when you are back online and submit.
        </p>
        {/* A full reload is intended here: the client router cannot help while offline. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="mt-5 inline-block rounded-md bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground">
          Try again
        </a>
      </div>
    </div>
  );
}
