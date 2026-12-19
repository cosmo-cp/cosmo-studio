import { NotificationBell } from '@/features/notifications/notification-bell';
import { ModeToggle } from '@/components/mode-toggle';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';

export function SiteHeader() {
    return (
        <>
            <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b transition-[width,height] ease-linear group-has-data-[collapsible=icon]/sidebar-wrapper:h-(--header-height)">
                <div className="flex w-full items-center gap-1 px-4 py-3 lg:gap-2 lg:px-6">
                    <SidebarTrigger className="-ml-1" />
                    <div className="mx-2 flex h-4 shrink-0 items-stretch">
                        <Separator orientation="vertical" />
                    </div>
                    <div className="ml-auto flex items-center gap-2">
                        <Button variant="ghost" asChild size="sm" className="hidden sm:flex">
                            <a
                                href="https://github.com/cosmo-cp/cosmo-studio"
                                rel="noopener noreferrer"
                                target="_blank"
                                className="dark:text-foreground"
                            >
                                Give us a Star on Github
                            </a>
                        </Button>
                        <NotificationBell />
                        <ModeToggle />
                    </div>
                </div>
            </header>
        </>
    );
}
