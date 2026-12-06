/**
 * Round 1 guesstimate questions, in play order. `note` is shown to the host with the answer.
 * `hint` is stored on the question but not shown to teams or the host (see quizHintsEnabled in src/lib/rounds.ts).
 */
export const GUESSTIMATES: { text: string; answer: number; note: string; hint: string }[] = [
  { text: "How many active internet users are there worldwide?", answer: 6_200_000_000, note: "6.2 billion", hint: "Global population is approximately 8.3 billion." },
  { text: "How many grains of rice are in a 1 kg bag?", answer: 45_000, note: "45,000 grains", hint: "One teaspoon holds approximately 5 grams of rice." },
  { text: "How many smartphones are sold in India annually?", answer: 150_000_000, note: "150 million", hint: "Smartphones are typically replaced every 3–4 years." },
  { text: "How many golf balls can fit inside a double-decker bus?", answer: 1_000_000, note: "1 million", hint: "A golf ball has a diameter of 4.3 cm." },
  { text: "How many weddings take place in India annually?", answer: 10_000_000, note: "10 million", hint: "India's population is approximately 1.4 billion." },
  { text: "What is the daily revenue of a busy Starbucks outlet in New York?", answer: 10_000, note: "US$10,000", hint: "The outlet operates for 16 hours daily." },
  { text: "How many UPI transactions take place in India daily?", answer: 820_000_000, note: "820 million", hint: "Assume approximately 400 million UPI users." },
  { text: "How many petrol pumps are there in India?", answer: 90_000, note: "90,000", hint: "India has approximately 300 million registered vehicles." },
  { text: "What is the combined weight of all humans on Earth, in metric tonnes?", answer: 400_000_000, note: "400 million tonnes", hint: "Approximately 25% of humanity is under 15 years old." },
  { text: "How many years would it take to count aloud to one billion without stopping?", answer: 95, note: "95 years", hint: "One year contains approximately 31.5 million seconds." },
  { text: "What is McDonald's annual global corporate revenue?", answer: 27_000_000_000, note: "US$27 billion", hint: "McDonald's operates approximately 45,000 restaurants worldwide, mostly franchised." },
  { text: "How many passengers are airborne worldwide at an average moment?", answer: 1_000_000, note: "1 million", hint: "Approximately 100,000 flights take off daily." },
  { text: "How many litres of water does an average urban Indian consume at home daily?", answer: 135, note: "135 litres", hint: "A standard bucket holds approximately 15 litres." },
  { text: "How many online food delivery orders are placed in India daily?", answer: 6_500_000, note: "6.5 million", hint: "Assume approximately 100 million potential customers regularly use delivery apps." },
  { text: "What is the annual market value of school bags in India?", answer: 100_000_000_000, note: "₹10,000 crore", hint: "India has approximately 250 million school students." },
  { text: "How many babies are born worldwide every minute?", answer: 250, note: "250", hint: "Global average life expectancy is approximately 73 years." },
  { text: "How many hours does humanity collectively spend using smartphones daily?", answer: 20_000_000_000, note: "20 billion hours", hint: "Approximately 5 billion people use smartphones." },
  { text: "If every iPhone ever sold were stacked flat, how tall would the stack be in kilometres?", answer: 24_000, note: "24,000 km", hint: "An average iPhone is approximately 8 mm thick." },
  { text: "How many ATMs are there in India?", answer: 250_000, note: "250,000", hint: "India has approximately 1 billion adults." },
  { text: "How many employees does Amazon have worldwide?", answer: 1_500_000, note: "1.5 million", hint: "Amazon generates over $600 billion in annual revenue." },
];
