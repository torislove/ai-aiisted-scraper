/**
 * Founder profile + investor contact constants.
 * Replace whatsappNumber and email with the founder's live details before launch.
 * Only Kadiyala Manoj is the founder of Scraper.
 */
export const FOUNDER = {
  name: 'Kadiyala Manoj',
  firstName: 'Kadiyala',
  role: 'Founder, Scraper',
  photo: '/manoj.jpg',
  equity: '20%',
  markets: '5',
  whatsappNumber: '919000000000',
  email: 'founder@scraper.co.in'
};

export const FOUNDER_WHATSAPP = `https://wa.me/${FOUNDER.whatsappNumber}?text=${encodeURIComponent(
  'Hi Kadiyala, I saw the 20% equity opportunity on Scraper and would like to discuss investing.'
)}`;

export const FOUNDER_EMAIL = `mailto:${FOUNDER.email}?subject=${encodeURIComponent(
  'Investor enquiry — 20% equity in Scraper'
)}&body=${encodeURIComponent(
  'Hi Kadiyala,\n\nI reviewed Scraper and would like to discuss the 20% equity allocation.\n\nAbout me:\n'
)}`;
