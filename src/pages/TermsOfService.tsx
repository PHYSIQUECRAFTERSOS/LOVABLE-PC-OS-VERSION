import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";

const TermsOfService = () => {
  const navigate = useNavigate();

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur border-b border-border px-4 py-3">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate(-1)}>
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <h1 className="font-display text-lg font-bold text-foreground">Terms of Service</h1>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
        <p className="text-xs text-muted-foreground italic">Last Updated: March 14, 2026</p>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">1. Acceptance of Terms</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            By accessing and using the Physique Crafters application, you accept and agree to be bound by these
            Terms of Service. If you do not agree, you may not use the application.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">2. Service Description</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Physique Crafters provides personalized fitness and nutrition coaching through a digital platform.
            The service includes customized training programs, nutrition guidance, progress tracking, and
            direct communication with assigned coaches.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">3. Medical Disclaimer</h2>
          <p className="text-sm text-foreground/80 leading-relaxed font-medium">
            Physique Crafters is NOT a medical service and does NOT provide medical advice, diagnosis, or treatment.
            All content, programs, and recommendations are for informational and educational purposes only.
            You should consult a qualified healthcare professional before beginning any fitness or nutrition program.
            If you experience any pain, discomfort, or adverse reaction, stop immediately and seek medical attention.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">4. Eligibility</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            You must be at least 18 years old to use this service. Access is by invitation only from authorized
            Physique Crafters coaches.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">5. User Responsibilities</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            You agree to: provide accurate personal and health information, follow programs responsibly,
            report injuries or adverse reactions immediately, not share your program with others,
            and complete check-ins as scheduled.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">6. Results Disclaimer</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Results vary based on individual effort, adherence, genetics, and other factors. Physique Crafters
            does not guarantee specific results. Any testimonials or transformations shown represent individual
            outcomes and are not guaranteed.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">7. Payment Terms</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            This app offers the following auto-renewable subscription plans, available for purchase through Apple's In-App Purchase system:
          </p>
          <ul className="text-sm text-foreground/80 leading-relaxed list-disc pl-6 space-y-2">
             <li><strong>Weekly Updates:</strong> $499.99 USD per month. Includes weekly progress updates, custom training program, custom meal plan, and custom supplement plan.</li>
             <li><strong>Bi-Weekly Updates:</strong> $399.00 USD per month. Includes bi-weekly progress updates, custom training program, custom meal plan, and custom supplement plan.</li>
          </ul>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Payment will be charged to your Apple ID account at confirmation of purchase. Subscriptions automatically renew unless auto-renew is turned off at least 24 hours before the end of the current period. Your account will be charged for renewal within 24 hours prior to the end of the current period at the rate of your selected plan. You can manage and cancel your subscriptions by going to your Account Settings on the App Store after purchase. Any unused portion of a free trial period, if offered, will be forfeited when you purchase a subscription. Prices are in USD and may vary in other countries. All prices are subject to change, and price changes will take effect at the start of the next subscription period following the date of the price change. Refunds are handled according to Apple's refund policies.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">8. Intellectual Property</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            All training programs, meal plans, and content provided through Physique Crafters are proprietary
            and may not be copied, distributed, or shared without written permission.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">9. Limitation of Liability</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Physique Crafters, its coaches, employees, and affiliates shall not be liable for any injuries,
            damages, or losses arising from your use of the service. You assume all risks associated with
            participating in fitness and nutrition programs.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">10. Termination</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            We reserve the right to suspend or terminate your access for violation of these terms, non-payment,
            or conduct that endangers the community.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">11. Third-Party Health Integrations</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Physique Crafters offers optional integrations with third-party health and fitness platforms including
            Apple Health, Health Connect and Fitbit (through Google Health). By connecting these services, you
            authorize Physique Crafters to access specific health and activity data (such as steps and sleep) from
            the connected platform. You may revoke this authorization at any time through the Settings page in the app or through
            the connected platform's account settings. Revoking access will immediately delete stored authentication
            tokens. Previously synced data will remain in your account unless you request full data deletion.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">12. Health Data Use Limitations</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            Health and fitness data obtained through third-party integrations is used exclusively to support your
            personalized coaching program, including progress tracking and analytics visible to you and your assigned
            coach. This data is <strong>never</strong> used for:
          </p>
          <ul className="text-sm text-foreground/80 leading-relaxed list-disc pl-6 space-y-1">
            <li>Advertising, marketing, or user profiling</li>
            <li>Sale or transfer to data brokers</li>
            <li>Insurance underwriting, lending, or employment decisions</li>
            <li>Any purpose unrelated to fitness coaching services</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">Copyright &amp; Content Reports</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            If you believe content posted in the app infringes your copyright or breaks these terms, use the Report option on the post or email support@physiquecrafters.com with a link to the content, a description of the work, your contact details, and a statement that you are the owner or authorized to act for them. We review reports promptly and remove infringing content.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-primary font-display text-base font-semibold">13. Contact</h2>
          <p className="text-sm text-foreground/80 leading-relaxed">
            For questions about these terms, contact: support@physiquecrafters.com. Mailing address: Physique Crafters, Newark, DE 19713, USA.
          </p>
        </section>
      </div>
    </div>
  );
};

export default TermsOfService;
