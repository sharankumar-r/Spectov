import { describe, it, expect } from 'vitest';
import {
  recogniseAadhaar,
  recognisePAN,
  recogniseGSTIN,
  recogniseIFSC,
  recogniseUPI,
  recogniseEmail,
  recognisePhoneIN,
  recogniseCard,
  recogniseDOB,
  scanTextRecognisers,
} from '../../src/detect/recognisers.js';
import { generateGSTINCheckDigit } from '../../src/detect/gstin.js';
import { generateVerhoeffCheckDigit } from '../../src/detect/verhoeff.js';

describe('Deterministic Recognisers (at least 5 positive and 5 negative examples each)', () => {
  describe('AADHAAR', () => {
    const valid1 = '23456789012' + generateVerhoeffCheckDigit('23456789012');
    const valid2 = '34567890123' + generateVerhoeffCheckDigit('34567890123');
    const valid3 = '56789012345' + generateVerhoeffCheckDigit('56789012345');
    const valid4 = '98765432109' + generateVerhoeffCheckDigit('98765432109');
    const valid5 = '43210987654' + generateVerhoeffCheckDigit('43210987654');

    const positives = [
      valid1,
      `${valid2.slice(0, 4)} ${valid2.slice(4, 8)} ${valid2.slice(8, 12)}`,
      `${valid3.slice(0, 4)}-${valid3.slice(4, 8)}-${valid3.slice(8, 12)}`,
      valid4,
      `${valid5.slice(0, 4)} ${valid5.slice(4, 8)} ${valid5.slice(8, 12)}`,
    ];

    const negatives = [
      '123456789012', // starts with 1 (Aadhaar first digit must be 2-9)
      '012345678901', // starts with 0
      valid1.slice(0, 11), // 11 digits (near miss)
      valid1 + '9', // 13 digits
      valid1.slice(0, 11) + (valid1.slice(11) === '5' ? '6' : '5'), // bad checksum
    ];

    it('identifies 5+ valid Aadhaar representations', () => {
      positives.forEach((val) => {
        const res = recogniseAadhaar(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('AADHAAR');
      });
    });

    it('rejects 5+ negative/near-miss Aadhaar candidates', () => {
      negatives.forEach((val) => {
        const res = recogniseAadhaar(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('PAN', () => {
    const positives = [
      'ABCDE1234F',
      'AAAPA1234B',
      'ZXCVB9876Q',
      'MNOPQ5678R',
      'JKLMN4321S',
    ];

    const negatives = [
      'abcde1234f', // lowercase letters (near-miss)
      'ABCD1234F', // 4 letters (near-miss)
      'ABCDEF1234F', // 6 letters (near-miss)
      'ABCDE123F', // 3 digits
      'ABCDE12345', // trailing digit instead of letter
    ];

    it('identifies 5+ valid PAN patterns', () => {
      positives.forEach((val) => {
        const res = recognisePAN(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('PAN');
      });
    });

    it('rejects 5+ negative/near-miss PAN candidates', () => {
      negatives.forEach((val) => {
        const res = recognisePAN(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('GSTIN', () => {
    const g1 = '27AAPFU0939F1Z' + generateGSTINCheckDigit('27AAPFU0939F1Z');
    const g2 = '07AAAAA0000A1Z' + generateGSTINCheckDigit('07AAAAA0000A1Z');
    const g3 = '29ABCDE1234F1Z' + generateGSTINCheckDigit('29ABCDE1234F1Z');
    const g4 = '33AABCS1429B1Z' + generateGSTINCheckDigit('33AABCS1429B1Z');
    const g5 = '09AAACG0569N1Z' + generateGSTINCheckDigit('09AAACG0569N1Z');

    const positives = [g1, g2, g3, g4, g5];
    const negatives = [
      g1.slice(0, 14) + (g1.slice(14) === 'A' ? 'B' : 'A'), // bad checksum (near-miss)
      g1.toLowerCase(), // lowercase
      '00AAPFU0939F1Z5', // state code 00
      g1.slice(0, 14), // 14 characters
      '27AAPFU0939F1X5', // 14th char not Z
    ];

    it('identifies 5+ valid GSTINs', () => {
      positives.forEach((val) => {
        const res = recogniseGSTIN(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('GSTIN');
      });
    });

    it('rejects 5+ negative/near-miss GSTIN candidates', () => {
      negatives.forEach((val) => {
        const res = recogniseGSTIN(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('IFSC', () => {
    const positives = [
      'HDFC0001234',
      'SBIN0000456',
      'ICIC0000789',
      'PUNB0123456',
      'BARB0000001',
    ];

    const negatives = [
      'HDFC1001234', // 5th character not 0 (near-miss)
      'HDF00012345', // 3 letter bank code (near-miss)
      'hdfc0001234', // lowercase
      'HDFC000123', // 10 chars
      'HDFC00012345', // 12 chars
    ];

    it('identifies 5+ valid IFSC codes', () => {
      positives.forEach((val) => {
        const res = recogniseIFSC(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('IFSC');
      });
    });

    it('rejects 5+ negative/near-miss IFSC candidates', () => {
      negatives.forEach((val) => {
        const res = recogniseIFSC(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('UPI vs EMAIL Disambiguation', () => {
    const upiPositives = [
      'rahul@oksbi',
      'priya.sharma@paytm',
      'shop123@upi',
      'john_doe@icici',
      'merchant-pay@axl',
    ];

    const upiNegatives = [
      'rahul@gmail.com', // email: has dot in domain!
      'priya@yahoo.co.in', // email
      'user@company.org', // email
      'invalid@123', // digits only handle
      '@oksbi', // missing local part
    ];

    const emailPositives = [
      'rahul@gmail.com',
      'priya.sharma@yahoo.co.in',
      'support@carenow-health.org',
      'customer.care@sub.bank.com',
      'doctor_99@clinic.net',
    ];

    const emailNegatives = [
      'rahul@oksbi', // UPI handle (no dot in domain)
      'priya.sharma@paytm', // UPI handle
      'user@localhost', // no dot/tld
      'plainaddress', // no @
      'user@.com', // missing domain name
    ];

    it('identifies 5+ valid UPI handles and rejects email collisions', () => {
      upiPositives.forEach((val) => {
        const res = recogniseUPI(val);
        expect(res, `Expected positive UPI for ${val}`).not.toBeNull();
        expect(res?.type).toBe('UPI');
      });
      upiNegatives.forEach((val) => {
        const res = recogniseUPI(val);
        expect(res, `Expected negative UPI for ${val}`).toBeNull();
      });
    });

    it('identifies 5+ valid emails and rejects UPI collisions', () => {
      emailPositives.forEach((val) => {
        const res = recogniseEmail(val);
        expect(res, `Expected positive email for ${val}`).not.toBeNull();
        expect(res?.type).toBe('EMAIL');
      });
      emailNegatives.forEach((val) => {
        const res = recogniseEmail(val);
        expect(res, `Expected negative email for ${val}`).toBeNull();
      });
    });
  });

  describe('Indian Mobile (PHONE_IN)', () => {
    const positives = [
      '+91 9876543210',
      '919876543210',
      '09876543210',
      '9876543210',
      '+91-81234-56789',
    ];

    const negatives = [
      '5123456789', // starts with 5 (must start with 6-9)
      '987654321', // 9 digits (near-miss)
      '98765432101', // 11 digits without prefix (near-miss)
      '+1 555-123-4567', // US phone number
      '98765abcde', // alphanumeric
    ];

    it('identifies 5+ valid Indian phone numbers', () => {
      positives.forEach((val) => {
        const res = recognisePhoneIN(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('PHONE_IN');
      });
    });

    it('rejects 5+ negative/near-miss phone candidates', () => {
      negatives.forEach((val) => {
        const res = recognisePhoneIN(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('CARD (Luhn validated)', () => {
    const positives = [
      '4111111111111111',
      '4111 1111 1111 1111',
      '4111-1111-1111-1111',
      '5500000000000004',
      '378282246310005',
    ];

    const negatives = [
      '4111111111111112', // bad Luhn checksum (near-miss)
      '411111111111', // 12 digits (too short)
      '41111111111111111111', // 20 digits (too long)
      '1234567890123', // invalid Luhn
      '4111aaaa1111bbbb', // non-digits
    ];

    it('identifies 5+ valid payment card numbers', () => {
      positives.forEach((val) => {
        const res = recogniseCard(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('CARD');
      });
    });

    it('rejects 5+ negative/near-miss card candidates', () => {
      negatives.forEach((val) => {
        const res = recogniseCard(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('DOB (Common Indian formats)', () => {
    const positives = [
      '15/08/1947',
      '26-01-1950',
      '01 Jan 2000',
      '31/12/1999',
      '15 Oct 1985',
    ];

    const negatives = [
      '32/01/2000', // invalid day 32 (near-miss)
      '15/13/2000', // invalid month 13 (near-miss)
      '00/05/1990', // day 0
      '15/08/1800', // year out of reasonable range (< 1900)
      'not-a-valid-date', // free text
    ];

    it('identifies 5+ valid DOB strings', () => {
      positives.forEach((val) => {
        const res = recogniseDOB(val);
        expect(res, `Expected positive for ${val}`).not.toBeNull();
        expect(res?.type).toBe('DOB');
      });
    });

    it('rejects 5+ negative/near-miss DOB candidates', () => {
      negatives.forEach((val) => {
        const res = recogniseDOB(val);
        expect(res, `Expected negative for ${val}`).toBeNull();
      });
    });
  });

  describe('scanTextRecognisers: free text extraction', () => {
    it('finds multiple distinct entities in a single free-text sentence', () => {
      const gstin = '27AAPFU0939F1Z' + generateGSTINCheckDigit('27AAPFU0939F1Z');
      const text = `Contact Rahul at rahul@oksbi or email support@example.com with GSTIN ${gstin} regarding card 4111111111111111`;
      const matches = scanTextRecognisers(text);
      const types = matches.map((m) => m.type);
      expect(types).toContain('UPI');
      expect(types).toContain('EMAIL');
      expect(types).toContain('GSTIN');
      expect(types).toContain('CARD');
    });
  });
});
