import { Injectable } from '@nestjs/common';
import { Algorithm, hash, verify, Version } from '@node-rs/argon2';

@Injectable()
export class PasswordHasher {
  async hashPassword(password: string): Promise<string> {
    return hash(password, {
      algorithm: Algorithm.Argon2id,
      version: Version.V0x13,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verifyPassword(hashValue: string, password: string): Promise<boolean> {
    return verify(hashValue, password);
  }
}
