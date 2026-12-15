import { Suspense } from 'react';
import { Shell } from '@/components/Shell';
import { Loading } from '@/components/ui';

// Everything behind sign-in renders in the browser; the server only sends the shell.
export default function AppLayout({ children }: LayoutProps<'/'>) {
  return <Suspense fallback={<Loading />}><Shell>{children}</Shell></Suspense>;
}
