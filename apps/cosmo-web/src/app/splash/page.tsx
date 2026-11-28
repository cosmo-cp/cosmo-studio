'use client';

import { CosmoIcon } from '@/components/cosmo-icon';
import { useUserProfileQuery } from '@/features/user/user-api';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export default function SplashPage() {
    const router = useRouter();
    const { user, isLoading } = useUserProfileQuery();

    useEffect(() => {
        router.prefetch('/chat');
        router.prefetch('/welcome');

        if (isLoading) return;

        const timeout = setTimeout(() => {
            if (user?.isConfigured) {
                router.push('/chat');
            } else {
                router.push('/welcome');
            }
        }, 1000);

        return () => {
            return clearTimeout(timeout);
        };
    }, [router, user?.isConfigured, isLoading]);

    return (
        <div className="h-screen flex items-center justify-center bg-background text-foreground">
            <div className="flex flex-col items-center gap-6">
                <div className="w-20 h-20 flex items-center justify-center rounded-2xl bg-primary text-primary-foreground animate-pulse">
                    <CosmoIcon size={76} />
                </div>
                <div className="flex flex-col items-center gap-2">
                    <h1 className="text-2xl font-semibold tracking-tight">Cosmo</h1>
                    <p className="text-sm text-muted-foreground">Studio</p>
                </div>
                <div className="flex items-center gap-1 mt-4">
                    <span
                        className="w-2 h-2 rounded-full bg-primary animate-bounce"
                        style={{ animationDelay: '-0.3s' }}
                    ></span>
                    <span
                        className="w-2 h-2 rounded-full bg-primary animate-bounce"
                        style={{ animationDelay: '-0.15s' }}
                    ></span>
                    <span
                        className="w-2 h-2 rounded-full bg-primary animate-bounce"
                        style={{ animationDelay: '0s' }}
                    ></span>
                </div>
            </div>
        </div>
    );
}
