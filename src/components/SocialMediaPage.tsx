import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CalendarDays, Instagram, Youtube, Settings, ShieldCheck } from "lucide-react";

export default function SocialMediaPage() {
  return (
    <div className="space-y-5 p-4 text-foreground">
      <div>
        <h2 className="text-xl font-semibold">Redes Sociais</h2>
        <p className="text-sm text-muted-foreground">Gestão de publicações e transmissões da emissora.</p>
      </div>
      <Tabs defaultValue="calendar">
        <TabsList className="flex h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="calendar"><CalendarDays className="mr-2 h-4 w-4" />Calendário</TabsTrigger>
          <TabsTrigger value="instagram"><Instagram className="mr-2 h-4 w-4" />Instagram</TabsTrigger>
          <TabsTrigger value="youtube"><Youtube className="mr-2 h-4 w-4" />YouTube</TabsTrigger>
          <TabsTrigger value="settings"><Settings className="mr-2 h-4 w-4" />Configurações</TabsTrigger>
        </TabsList>
        <TabsContent value="calendar" className="rounded-lg border p-5">
          <h3 className="font-semibold">Calendário de publicações</h3>
          <p className="mt-2 text-sm text-muted-foreground">A integração com as redes sociais ainda não está disponível. Nenhum agendamento é executado por este módulo.</p>
        </TabsContent>
        <TabsContent value="instagram" className="rounded-lg border p-5">
          <h3 className="font-semibold">Instagram</h3>
          <p className="mt-2 text-sm text-muted-foreground">Conexão e agendamento de posts, Stories e Reels ainda não habilitados.</p>
        </TabsContent>
        <TabsContent value="youtube" className="rounded-lg border p-5">
          <h3 className="font-semibold">YouTube — Lives</h3>
          <p className="mt-2 text-sm text-muted-foreground">Conexão e agendamento pela grade de programação ainda não habilitados.</p>
          <div className="mt-4 flex gap-2 rounded-lg border p-3 text-sm"><ShieldCheck className="h-5 w-5 shrink-0" />Automação bloqueada. A futura integração deverá validar feriados, exceções e confirmação do programa ao vivo antes de autorizar transmissões.</div>
        </TabsContent>
        <TabsContent value="settings" className="rounded-lg border p-5">
          <h3 className="font-semibold">Contas e segurança</h3>
          <p className="mt-2 text-sm text-muted-foreground">Nenhuma conta conectada por este módulo. A autorização individual das emissoras será disponibilizada após a integração oficial.</p>
        </TabsContent>
      </Tabs>
    </div>
  );
}
