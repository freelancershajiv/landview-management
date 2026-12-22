export const siteUrl = "https://www.landview.com.bd";
export const publicBusinessName = "LAND VIEW Architects & Engineers";
export const business = {
  name: publicBusinessName,
  email: "landviewcivil@gmail.com",
  telephone: "+8801408080400",
  architecturePhone: "+8801902500400",
  mapUrl: "https://maps.app.goo.gl/oCLmqzJFdiDbngu36",
  address: {
    "@type": "PostalAddress",
    streetAddress: "2nd Floor of F.Rahman AC Market, SSK Road",
    addressLocality: "Feni Sadar",
    addressRegion: "Feni",
    postalCode: "3900",
    addressCountry: "BD",
  },
};

/** The approved Feni office mailing address — shared by the website and all documents. */
export const officeAddress = `LAND VIEW, ${business.address.streetAddress}, ${business.address.addressLocality}, ${business.address.addressRegion}-${business.address.postalCode}, Bangladesh`;

export const businessSchema = {
  "@context": "https://schema.org",
  "@type": "ProfessionalService",
  "@id": `${siteUrl}/#organization`,
  name: business.name,
  alternateName: "LAND VIEW",
  url: siteUrl,
  logo: `${siteUrl}/land-view-logo.png`,
  image: `${siteUrl}/land-view-logo.png`,
  sameAs: ["https://www.facebook.com/landviewcivil/"],
  email: business.email,
  telephone: business.telephone,
  address: business.address,
  hasMap: business.mapUrl,
  description: "Engineering and architectural consultancy based in Feni, Bangladesh, providing building design, structural design, site supervision and coordinated technical services.",
  areaServed: [
    { "@type": "AdministrativeArea", name: "Feni" },
    { "@type": "Country", name: "Bangladesh" },
  ],
  knowsAbout: [
    "Architectural design",
    "Structural design",
    "3D exterior design",
    "3D interior design",
    "Electrical design",
    "Plumbing design",
    "Estimate and costing",
    "Building plan approval support",
    "Digital survey",
    "Soil investigation support",
    "Site supervision",
  ],
  contactPoint: [
    { "@type": "ContactPoint", contactType: "Engineering enquiries", telephone: business.telephone, areaServed: "BD" },
    { "@type": "ContactPoint", contactType: "Architecture enquiries", telephone: business.architecturePhone, areaServed: "BD" },
  ],
};

export function jsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
