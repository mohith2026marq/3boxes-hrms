import type { Metadata } from 'next';
import './globals.css';
import { DataProvider } from '@/components/DataProvider';
import AppShell from '@/components/AppShell';

export const metadata: Metadata = {
  title: '3Boxes HRMS — Meetings Module',
  description: 'Meetings module prototype for the 3Boxes HRMS application.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DataProvider>
          <AppShell>{children}</AppShell>
        </DataProvider>
      </body>
    </html>
  );
}
